import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api.ts";
import type { DidDocument, Session } from "../../lib/types/api.ts";
import {
  unsafeAsAccessToken,
  unsafeAsDid,
  unsafeAsEmail,
  unsafeAsHandle,
  unsafeAsRefreshToken,
} from "../../lib/types/branded.ts";
import { DidDocumentPage } from "./DidDocumentPage.tsx";

const did = "did:web:alice.example.com";

const session: Session = {
  did: unsafeAsDid(did),
  handle: unsafeAsHandle("alice.example.com"),
  accessJwt: unsafeAsAccessToken("access-token"),
  refreshJwt: unsafeAsRefreshToken("refresh-token"),
  contactKind: "email",
  email: unsafeAsEmail("alice@example.com"),
  emailConfirmed: true,
  accountKind: "active",
  isAdmin: false,
};

const atprotoKey = "zQ3shatprotoSigningKey000000000000000000000000";
const kemKey = "zDnaekemPublicKey00000000000000000000000000000000";

const didDocument = {
  "@context": ["https://www.w3.org/ns/did/v1"],
  id: did,
  alsoKnownAs: ["at://alice.example.com"],
  verificationMethod: [
    {
      id: `${did}#atproto`,
      type: "Multikey",
      controller: did,
      publicKeyMultibase: atprotoKey,
    },
    {
      id: `${did}#atproto_kem`,
      type: "Multikey",
      controller: did,
      publicKeyMultibase: kemKey,
    },
  ],
  service: [
    {
      id: "#atproto_pds",
      type: "AtprotoPersonalDataServer",
      serviceEndpoint: "https://pds.example.com",
    },
  ],
} as unknown as DidDocument;

function renderPage() {
  return render(
    <MemoryRouter>
      <Routes>
        <Route element={<Outlet context={session} />}>
          <Route index element={<DidDocumentPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

async function replaceSource(source: string) {
  const user = userEvent.setup();
  const editor = await screen.findByRole("textbox", {
    name: "Current DID Document",
  });
  await user.clear(editor);
  // userEvent treats braces as key descriptors, so paste the JSON instead.
  editor.focus();
  await user.paste(source);
  await user.click(screen.getByRole("button", { name: "Save Changes" }));
}

describe("DidDocumentPage", () => {
  beforeEach(() => {
    vi.spyOn(api, "getDidDocument").mockResolvedValue(didDocument);
  });

  it("saves #atproto and #atproto_kem keys as fragments", async () => {
    const user = userEvent.setup();
    const update = vi
      .spyOn(api, "updateDidDocument")
      .mockResolvedValue({ success: true });

    renderPage();

    expect(
      await screen.findByRole("textbox", { name: "Current DID Document" }),
    ).toHaveDisplayValue(JSON.stringify(didDocument, null, 2));
    await user.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(session.accessJwt, {
        alsoKnownAs: ["at://alice.example.com"],
        verificationMethods: [
          expect.objectContaining({
            id: "#atproto",
            type: "Multikey",
            publicKeyMultibase: atprotoKey,
          }),
          expect.objectContaining({
            id: "#atproto_kem",
            type: "Multikey",
            publicKeyMultibase: kemKey,
          }),
        ],
        serviceEndpoint: "https://pds.example.com",
      }),
    );
    expect(
      await screen.findByText("DID document updated successfully"),
    ).toBeVisible();
  });

  it("repairs key ids doubled by an earlier save", async () => {
    const update = vi
      .spyOn(api, "updateDidDocument")
      .mockResolvedValue({ success: true });

    renderPage();
    await replaceSource(
      JSON.stringify({
        ...didDocument,
        verificationMethod: [
          {
            id: `${did}#${did}#atproto`,
            type: "Multikey",
            publicKeyMultibase: atprotoKey,
          },
        ],
      }),
    );

    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        session.accessJwt,
        expect.objectContaining({
          verificationMethods: [
            {
              id: "#atproto",
              type: "Multikey",
              publicKeyMultibase: atprotoKey,
            },
          ],
        }),
      ),
    );
  });

  it("saves when another service uses an object endpoint", async () => {
    const update = vi
      .spyOn(api, "updateDidDocument")
      .mockResolvedValue({ success: true });

    renderPage();
    await replaceSource(
      JSON.stringify({
        ...didDocument,
        service: [
          ...didDocument.service,
          {
            id: "#other",
            type: "Other",
            serviceEndpoint: { uri: "https://other.example.com" },
          },
        ],
      }),
    );

    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        session.accessJwt,
        expect.objectContaining({
          serviceEndpoint: "https://pds.example.com",
        }),
      ),
    );
  });

  it.each([
    ["malformed JSON", "{ not json"],
    [
      "a document without a service array",
      JSON.stringify({ ...didDocument, service: undefined }),
    ],
    ["a wrapped document", JSON.stringify({ didDocument })],
    [
      "a PDS service without an endpoint",
      JSON.stringify({
        ...didDocument,
        service: [{ id: "#atproto_pds", type: "AtprotoPersonalDataServer" }],
      }),
    ],
    [
      "an empty key fragment",
      JSON.stringify({
        ...didDocument,
        verificationMethod: [
          { id: "#", type: "Multikey", publicKeyMultibase: atprotoKey },
        ],
      }),
    ],
    [
      "a key id on another DID",
      JSON.stringify({
        ...didDocument,
        verificationMethod: [
          {
            id: "did:web:mallory.example.com#atproto",
            type: "Multikey",
            publicKeyMultibase: atprotoKey,
          },
        ],
      }),
    ],
  ])("reports %s without calling the API", async (_, source) => {
    const update = vi.spyOn(api, "updateDidDocument");

    renderPage();
    await replaceSource(source);

    expect(
      await screen.findByText(/^The DID document must be valid JSON/),
    ).toBeVisible();
    expect(update).not.toHaveBeenCalled();
  });
});
