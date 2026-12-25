import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { ConsentData } from "../../lib/pacifico/consent.ts";
import {
  atprotoScope,
  consentScope,
  permissionSet,
  transitionGenericScope,
} from "../../tests/consent-fixtures.ts";
import { OAuthConsentPage } from "./OAuthConsentPage.tsx";

const requestUri = "urn:ietf:params:oauth:request_uri:consent";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const starScope = consentScope("repo:org.tangled.feed.star", {
  resource: "repo",
  prefix: "org.tangled.feed",
  name: "star",
  tag: "create, update, delete",
});
const pullScope = consentScope("repo:org.tangled.repo.pull?action=create", {
  resource: "repo",
  prefix: "org.tangled.repo",
  name: "pull",
  tag: "create",
});
const multiCollectionScope = consentScope(
  "repo?collection=app.bsky.feed.like&collection=app.bsky.feed.post&action=create",
  {
    resource: "repo",
    name: "app.bsky.feed.like, app.bsky.feed.post",
    tag: "create",
    lines: [
      { name: "repo:app.bsky.feed.like", tag: "create" },
      { name: "repo:app.bsky.feed.post", tag: "create" },
    ],
  },
  { superseded: true },
);
const spaceScope = consentScope(
  "space:com.example.forum?action=read",
  {
    resource: "space",
    prefix: "com.example",
    name: "forum",
    tag: "action=read",
  },
  { superseded: true },
);
const restrictedEmail = consentScope(
  "account:email?action=manage",
  { resource: "account", name: "email", tag: "manage" },
  { restricted: true, display_name: "Manage email" },
);
const tangledSet = permissionSet(
  "org.tangled.authFull",
  [
    consentScope("rpc:org.tangled.repo.create?aud=*", {
      resource: "rpc",
      prefix: "org.tangled.repo",
      name: "create",
      tag: "aud=*",
    }),
    consentScope(
      "rpc:org.tangled.repo.delete?aud=*",
      {
        resource: "rpc",
        prefix: "org.tangled.repo",
        name: "delete",
        tag: "aud=*",
      },
      { restricted: true },
    ),
  ],
  { title: "Tangled", detail: "Everything Tangled needs", superseded: true },
);

const consent: ConsentData = {
  request_uri: requestUri,
  client_id: "https://app.example/client-metadata.json",
  client_name: "Example App",
  client_uri: "https://app.example",
  scopes: [
    atprotoScope,
    transitionGenericScope,
    starScope,
    pullScope,
    multiCollectionScope,
    spaceScope,
    restrictedEmail,
  ],
  permission_sets: [tangledSet],
  failed_sets: [{ nsid: "com.example.gone", reason: "not_found" }],
  rejected_scopes: [
    { scope: "bogus:thing", reason: "unrecognized" },
    { scope: "rpc:com.example.unregistered?aud=*", reason: "not_registered" },
    { scope: "weird", reason: "something_new" },
  ],
  transition_supersedes: true,
  show_consent: true,
  did: "did:plc:alice",
  handle: "alice.example.com",
};

function renderConsent(data: ConsentData = consent) {
  window.history.replaceState(
    {},
    "",
    `/app/oauth/consent?request_uri=${encodeURIComponent(requestUri)}`,
  );
  const fetchMock = vi.fn<
    (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  >(async (input, init) => {
    const url = String(input);
    if (url.startsWith("/oauth/authorize/consent?")) return json(data);
    if (url === "/oauth/authorize/consent" && init?.method === "POST")
      return json({ redirect_uri: "https://app.example/callback" });
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  render(
    <MemoryRouter>
      <OAuthConsentPage />
    </MemoryRouter>,
  );
  return fetchMock;
}

async function section(title: string): Promise<HTMLElement> {
  const heading = await screen.findByRole("heading", {
    name: new RegExp(title),
  });
  const container = heading.closest("section");
  if (!container) throw new Error(`no section for ${title}`);
  return container;
}

describe("OAuth consent", () => {
  it("groups scopes by resource and shared NSID prefix", async () => {
    renderConsent();

    const repository = await section("Repository");
    expect(within(repository).getByText("org.tangled")).toBeInTheDocument();
    expect(
      within(repository).getByRole("checkbox", { name: /feed\.star/ }),
    ).toBeInTheDocument();
    expect(
      within(repository).getByRole("checkbox", {
        name: /repo\.pull\s*create$/,
      }),
    ).toBeInTheDocument();
    expect(
      within(repository).getByRole("checkbox", {
        name: /app\.bsky\.feed\.like, app\.bsky\.feed\.post/,
      }),
    ).toBeInTheDocument();
    expect(
      within(await section("Spaces")).getByRole("checkbox", {
        name: /com\.example\.forum\s*action=read/,
      }),
    ).toBeInTheDocument();
  });

  it("describes legacy scopes in prose and localizes atproto", async () => {
    renderConsent();

    const atproto = await screen.findByRole("checkbox", {
      name: /AT Protocol Access/,
    });
    expect(atproto).toBeChecked();
    expect(atproto).toBeDisabled();
    expect(
      screen.getByText(
        "AT Protocol baseline (permissions determined by selected options below)",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Read and write everything in your account"),
    ).toBeInTheDocument();
  });

  it("breaks a permission set down into the scope lines it grants", async () => {
    renderConsent();

    const bundles = await section("Permission bundles");
    await userEvent
      .setup()
      .click(within(bundles).getByText("Show included permissions (1)"));

    expect(
      within(bundles).getByText("rpc:org.tangled.repo.create"),
    ).toBeVisible();
    expect(
      within(bundles).queryByText("rpc:org.tangled.repo.delete"),
    ).not.toBeInTheDocument();
  });

  it("lists restricted, failed, and rejected permissions as unavailable", async () => {
    renderConsent();

    const unavailable = await section("Unavailable permissions");
    await within(unavailable).findByText("Manage email");
    expect(within(unavailable).getByText("account:email")).toBeInTheDocument();
    expect(
      within(unavailable).getByText("rpc:org.tangled.repo.delete"),
    ).toBeInTheDocument();
    expect(
      within(unavailable).getByText(
        "This bundle could not be found and cannot be granted.",
      ),
    ).toBeInTheDocument();
    expect(within(unavailable).getByText("Not granted")).toBeInTheDocument();
    expect(within(unavailable).getByText("bogus:thing")).toBeInTheDocument();
    expect(
      within(unavailable).getByText(
        "This server does not recognize this permission, so it cannot be granted.",
      ),
    ).toBeInTheDocument();
    expect(
      within(unavailable).getByText(
        "The application did not register this permission, so it cannot be granted.",
      ),
    ).toBeInTheDocument();
    expect(
      within(unavailable).getByText("This permission cannot be granted."),
    ).toBeInTheDocument();
  });

  it("locks superseded scopes while generic transition access is selected", async () => {
    const user = userEvent.setup();
    renderConsent({
      ...consent,
      scopes: consent.scopes.map((scope) =>
        scope === transitionGenericScope ? { ...scope, granted: false } : scope,
      ),
    });

    const generic = await screen.findByRole("checkbox", {
      name: /Full account access/,
    });
    const forum = screen.getByRole("checkbox", { name: /com\.example\.forum/ });
    const tangled = screen.getByRole("checkbox", { name: /^Tangled/ });
    expect(generic).not.toBeChecked();
    expect(forum).toBeEnabled();

    await user.click(generic);

    expect(forum).toBeChecked();
    expect(forum).toBeDisabled();
    expect(tangled).toBeDisabled();
    expect(
      screen.getAllByText("Already covered by transition:generic"),
    ).toHaveLength(3);
  });

  it("toggles every selectable scope in a section at once", async () => {
    const user = userEvent.setup();
    const fetchMock = renderConsent({
      ...consent,
      transition_supersedes: false,
    });

    const repository = await section("Repository");
    const selectAll = await within(repository).findByRole("checkbox", {
      name: /Repository/,
    });
    expect(selectAll).toBeChecked();

    await user.click(selectAll);

    expect(within(repository).getByText("0/3")).toBeInTheDocument();
    expect(
      within(repository).getByRole("checkbox", { name: /feed\.star/ }),
    ).not.toBeChecked();

    await user.click(screen.getByRole("button", { name: "Authorize" }));

    const post = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "POST",
    );
    expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({
      approved_scopes: [
        "atproto",
        "transition:generic",
        "space:com.example.forum?action=read",
        "include:org.tangled.authFull",
      ],
    });
  });
});
