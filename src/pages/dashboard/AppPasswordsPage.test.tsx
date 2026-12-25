import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { READ_ONLY_SCOPES } from "../../lib/read-only-endpoints.ts";
import type { AppPassword, Session } from "../../lib/types/api.ts";
import {
  unsafeAsAccessToken,
  unsafeAsDid,
  unsafeAsEmail,
  unsafeAsHandle,
  unsafeAsISODate,
  unsafeAsRefreshToken,
} from "../../lib/types/branded.ts";
import { DashboardPreview } from "../dev/DashboardPreview.tsx";
import {
  AppPasswordsPage,
  type AppPasswordsPageApi,
} from "./AppPasswordsPage.tsx";

const session: Session = {
  did: unsafeAsDid("did:plc:testaccount"),
  handle: unsafeAsHandle("alice.pacifico.test"),
  accessJwt: unsafeAsAccessToken("test-access-token"),
  refreshJwt: unsafeAsRefreshToken("test-refresh-token"),
  contactKind: "email",
  email: unsafeAsEmail("alice@example.com"),
  emailConfirmed: true,
  accountKind: "active",
  isAdmin: false,
};

const createdAt = unsafeAsISODate("2026-08-18T14:30:00.000Z");

function renderPage(passwords: AppPassword[] = []) {
  const apiClient = {
    listAppPasswords: vi.fn<AppPasswordsPageApi["listAppPasswords"]>(
      async () => ({ passwords }),
    ),
    createAppPassword: vi.fn<AppPasswordsPageApi["createAppPassword"]>(
      async (_token, name, scopes) => ({
        name,
        password: "test-password",
        createdAt,
        scopes,
      }),
    ),
    revokeAppPassword: vi.fn<AppPasswordsPageApi["revokeAppPassword"]>(
      async () => {},
    ),
  } satisfies AppPasswordsPageApi;
  render(
    <DashboardPreview path="/app/app-passwords" session={session}>
      <AppPasswordsPage apiClient={apiClient} />
    </DashboardPreview>,
  );
  return apiClient;
}

describe("AppPasswordsPage", () => {
  it.each([
    ["Full Access", undefined],
    ["Read Only", READ_ONLY_SCOPES],
    ["Post Only", "atproto repo:app.bsky.feed.post?action=create blob:*/*"],
  ])(
    "creates a %s password with Tranquil-valid scopes",
    async (label, scopes) => {
      const user = userEvent.setup();
      const apiClient = renderPage();

      await user.click(
        await screen.findByRole("button", { name: "Create an app password" }),
      );
      const dialog = screen.getByRole("dialog", {
        name: "Create an app password",
      });
      await user.type(within(dialog).getByLabelText("Name"), "Client");
      await user.selectOptions(
        within(dialog).getByLabelText("Permissions"),
        label,
      );
      await user.click(within(dialog).getByRole("button", { name: "Create" }));

      expect(apiClient.createAppPassword).toHaveBeenCalledWith(
        session.accessJwt,
        "Client",
        scopes,
      );
    },
  );

  it("labels passwords by the scopes Tranquil lists for them", async () => {
    renderPage([
      { name: "Older full", createdAt },
      {
        name: "Full",
        createdAt,
        scopes: "atproto transition:generic transition:chat.bsky",
      },
      {
        name: "Full without chat",
        createdAt,
        scopes: "atproto transition:generic",
      },
      { name: "Reader", createdAt, scopes: READ_ONLY_SCOPES },
      {
        name: "Poster",
        createdAt,
        scopes: "atproto repo:app.bsky.feed.post?action=create blob:*/*",
      },
      {
        name: "Liker",
        createdAt,
        scopes: "atproto repo:app.bsky.feed.like?action=create",
      },
    ]);

    await screen.findByText("Older full");
    const labelFor = (name: string) =>
      within(screen.getByText(name).parentElement!)
        .getAllByText(/./)
        .map((element) => element.textContent)
        .filter((text) => text !== name);
    expect({
      "Older full": labelFor("Older full"),
      Full: labelFor("Full"),
      "Full without chat": labelFor("Full without chat"),
      Reader: labelFor("Reader"),
      Poster: labelFor("Poster"),
      Liker: labelFor("Liker"),
    }).toEqual({
      "Older full": ["Full Access"],
      Full: ["Full Access"],
      "Full without chat": ["Full Access"],
      Reader: ["Read Only"],
      Poster: ["Post Only"],
      Liker: ["Custom"],
    });
  });
});
