import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import {
  unsafeAsAccessToken,
  unsafeAsDid,
  unsafeAsEmail,
  unsafeAsHandle,
  unsafeAsISODate,
  unsafeAsRefreshToken,
} from "../../lib/types/branded.ts";
import type {
  ConnectedApp,
  ListConnectedAppsResponse,
  Session,
} from "../../lib/types/api.ts";
import {
  ConnectedAppsPage,
  type ConnectedAppsPageApi,
} from "./ConnectedAppsPage.tsx";

const session: Session = {
  did: unsafeAsDid("did:plc:account"),
  handle: unsafeAsHandle("alice.example.com"),
  accessJwt: unsafeAsAccessToken("access-token"),
  refreshJwt: unsafeAsRefreshToken("refresh-token"),
  contactKind: "email",
  email: unsafeAsEmail("alice@example.com"),
  emailConfirmed: true,
  accountKind: "active",
  isAdmin: false,
};

function skywriter(overrides: Partial<ConnectedApp> = {}): ConnectedApp {
  return {
    clientId: "https://skywriter.example/client-metadata.json",
    clientName: "Skywriter",
    rememberedScopes: ["atproto", "repo:app.bsky.feed.post?action=create"],
    sessions: [
      {
        id: "session-skywriter",
        sessionType: "oauth",
        clientName: "Skywriter",
        createdAt: unsafeAsISODate("2026-09-03T18:10:00.000Z"),
        expiresAt: unsafeAsISODate("2026-09-10T18:10:00.000Z"),
        isCurrent: false,
        scopes: ["rpc:app.bsky.actor.getProfile?aud=did:web:api.bsky.app"],
      },
    ],
    ...overrides,
  };
}

function createApi(
  responses: Array<ListConnectedAppsResponse | Error>,
  overrides: Partial<ConnectedAppsPageApi> = {},
) {
  const listConnectedApps = vi.fn<ConnectedAppsPageApi["listConnectedApps"]>(
    async () => {
      const next = responses.length > 1 ? responses.shift()! : responses[0];
      if (next instanceof Error) throw next;
      return next;
    },
  );
  return {
    listConnectedApps,
    revokeAppChoices: vi.fn<ConnectedAppsPageApi["revokeAppChoices"]>(
      async () => ({ success: true }),
    ),
    revokeSession: vi.fn<ConnectedAppsPageApi["revokeSession"]>(
      async () => undefined,
    ),
    ...overrides,
  } satisfies ConnectedAppsPageApi;
}

function renderPage(
  apiClient: ConnectedAppsPageApi,
  props: Partial<Parameters<typeof ConnectedAppsPage>[0]> = {},
) {
  return render(
    <MemoryRouter initialEntries={["/app/connected-apps"]}>
      <Routes>
        <Route element={<Outlet context={session} />}>
          <Route
            path="/app/connected-apps"
            element={<ConnectedAppsPage apiClient={apiClient} {...props} />}
          />
        </Route>
        <Route path="/app/login" element={<p>Login page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("ConnectedAppsPage", () => {
  it("shows a loading state until apps arrive", async () => {
    renderPage(createApi([{ apps: [skywriter()] }]));

    expect(screen.getAllByText("Loading").length).toBeGreaterThan(0);
    expect(
      await screen.findByRole("heading", { name: "Skywriter" }),
    ).toBeInTheDocument();
  });

  it("shows an empty state when no apps are connected", async () => {
    renderPage(createApi([{ apps: [] }]));

    expect(
      await screen.findByText("No apps are connected to your account."),
    ).toBeInTheDocument();
  });

  it("shows a load error", async () => {
    renderPage(createApi([new Error("Server unavailable")]));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Server unavailable",
    );
  });

  it("shows remembered choices and session scopes verbatim", async () => {
    renderPage(createApi([{ apps: [skywriter()] }]));

    const choices = await screen.findByRole("list", {
      name: "Remembered Choices",
    });
    expect(
      within(choices).getByText("repo:app.bsky.feed.post?action=create"),
    ).toBeInTheDocument();
    const sessionScopes = screen.getByRole("list", { name: "Scopes:" });
    expect(
      within(sessionScopes).getByText(
        "rpc:app.bsky.actor.getProfile?aud=did:web:api.bsky.app",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("https://skywriter.example/client-metadata.json"),
    ).toBeInTheDocument();
  });

  it("revokes remembered choices after confirmation", async () => {
    const user = userEvent.setup();
    const apiClient = createApi([
      { apps: [skywriter()] },
      { apps: [skywriter({ rememberedScopes: [] })] },
    ]);
    renderPage(apiClient);

    const revokeButton = await screen.findByRole("button", {
      name: "Revoke remembered choices for Skywriter",
    });
    await user.click(revokeButton);
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Cancel",
      }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(apiClient.revokeAppChoices).not.toHaveBeenCalled();

    await user.click(revokeButton);
    const dialog = screen.getByRole("dialog", {
      name: "Revoke Remembered Choices",
    });
    expect(dialog).toHaveTextContent(
      "Revoke your remembered choices for Skywriter?",
    );
    await user.click(within(dialog).getByRole("button", { name: "Revoke" }));

    expect(apiClient.revokeAppChoices).toHaveBeenCalledOnce();
    expect(apiClient.revokeAppChoices).toHaveBeenCalledWith(
      session.accessJwt,
      "https://skywriter.example/client-metadata.json",
    );
    expect(await screen.findByText("Choices revoked")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.getByText("This app asks for your consent every time."),
    ).toBeInTheDocument();
  });

  it("keeps the dialog open with an error when revoking choices fails", async () => {
    const user = userEvent.setup();
    const apiClient = createApi([{ apps: [skywriter()] }], {
      revokeAppChoices: vi.fn<ConnectedAppsPageApi["revokeAppChoices"]>(
        async () => {
          throw new Error("Revocation rejected");
        },
      ),
    });
    renderPage(apiClient);

    await user.click(
      await screen.findByRole("button", {
        name: "Revoke remembered choices for Skywriter",
      }),
    );
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Revoke" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Revocation rejected",
    );
  });

  it("revokes another session after confirmation", async () => {
    const user = userEvent.setup();
    const signOut = vi.fn<() => Promise<unknown>>(async () => undefined);
    const apiClient = createApi([
      { apps: [skywriter()] },
      { apps: [skywriter({ sessions: [] })] },
    ]);
    renderPage(apiClient, { signOut });

    await user.click(
      await screen.findByRole("button", {
        name: /^Revoke Skywriter session created /,
      }),
    );
    const dialog = screen.getByRole("dialog", { name: "Revoke" });
    expect(dialog).toHaveTextContent("Skywriter");
    await user.click(within(dialog).getByRole("button", { name: "Revoke" }));

    expect(apiClient.revokeSession).toHaveBeenCalledWith(
      session.accessJwt,
      "session-skywriter",
    );
    expect(signOut).not.toHaveBeenCalled();
    expect(await screen.findByText("Session revoked")).toBeInTheDocument();
    expect(screen.getByText("No active sessions found.")).toBeInTheDocument();
  });

  it("signs out and returns to login when revoking the current session", async () => {
    const user = userEvent.setup();
    const signOut = vi.fn<() => Promise<unknown>>(async () => undefined);
    const app = skywriter();
    const apiClient = createApi([
      {
        apps: [
          {
            ...app,
            sessions: [{ ...app.sessions[0], id: "current", isCurrent: true }],
          },
        ],
      },
    ]);
    renderPage(apiClient, { signOut });

    await user.click(await screen.findByRole("button", { name: "Sign Out" }));
    const dialog = screen.getByRole("dialog", { name: "Sign Out" });
    expect(dialog).toHaveTextContent(
      "This will log you out of this session. Continue?",
    );
    await user.click(within(dialog).getByRole("button", { name: "Sign Out" }));

    expect(apiClient.revokeSession).toHaveBeenCalledWith(
      session.accessJwt,
      "current",
    );
    expect(signOut).toHaveBeenCalledOnce();
    expect(await screen.findByText("Login page")).toBeInTheDocument();
  });

  it("removes an app once its last session is revoked and nothing is remembered", async () => {
    const user = userEvent.setup();
    const apiClient = createApi([
      { apps: [skywriter({ rememberedScopes: [] })] },
      { apps: [] },
    ]);
    renderPage(apiClient);

    await user.click(
      await screen.findByRole("button", {
        name: /^Revoke Skywriter session created /,
      }),
    );
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Revoke",
      }),
    );

    expect(await screen.findByText("Session revoked")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Skywriter" }),
    ).not.toBeInTheDocument();
  });

  it("keeps a revoked session hidden when the follow-up refresh fails", async () => {
    const user = userEvent.setup();
    const apiClient = createApi([
      { apps: [skywriter()] },
      new Error("Refresh failed"),
    ]);
    renderPage(apiClient);

    await user.click(
      await screen.findByRole("button", {
        name: /^Revoke Skywriter session created /,
      }),
    );
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Revoke",
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Refresh failed",
    );
    expect(
      screen.queryByRole("button", {
        name: /^Revoke Skywriter session created /,
      }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("No active sessions found.")).toBeInTheDocument();
  });

  it("stays on the page when the host handles current-session revocation", async () => {
    const user = userEvent.setup();
    const signOut = vi.fn<() => Promise<unknown>>(async () => undefined);
    const onCurrentSessionRevoked = vi.fn<() => void>();
    const app = skywriter();
    const apiClient = createApi([
      {
        apps: [
          {
            ...app,
            sessions: [{ ...app.sessions[0], id: "current", isCurrent: true }],
          },
        ],
      },
      { apps: [skywriter({ sessions: [] })] },
    ]);
    renderPage(apiClient, { signOut, onCurrentSessionRevoked });

    await user.click(await screen.findByRole("button", { name: "Sign Out" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Sign Out",
      }),
    );

    expect(signOut).toHaveBeenCalledOnce();
    expect(onCurrentSessionRevoked).toHaveBeenCalledOnce();
    expect(await screen.findByText("Session revoked")).toBeInTheDocument();
    expect(screen.queryByText("Login page")).not.toBeInTheDocument();
  });
});
