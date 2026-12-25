import { render, screen, within } from "@testing-library/react";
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
import type { Session, SessionInfo } from "../../lib/types/api.ts";
import { SessionsPage, type SessionsPageApi } from "./SessionsPage.tsx";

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

function sessionInfo(overrides: Partial<SessionInfo>): SessionInfo {
  return {
    id: "session",
    sessionType: "oauth",
    clientName: "Client",
    createdAt: unsafeAsISODate("2026-09-03T18:10:00.000Z"),
    expiresAt: unsafeAsISODate("2026-09-10T18:10:00.000Z"),
    isCurrent: false,
    ...overrides,
  };
}

function renderPage(sessions: SessionInfo[]) {
  const apiClient: SessionsPageApi = {
    listSessions: vi.fn<SessionsPageApi["listSessions"]>(async () => ({
      sessions,
    })),
    revokeSession: vi.fn<SessionsPageApi["revokeSession"]>(
      async () => undefined,
    ),
    revokeAllSessions: vi.fn<SessionsPageApi["revokeAllSessions"]>(
      async () => ({ revokedCount: 0 }),
    ),
  };
  return render(
    <MemoryRouter>
      <Routes>
        <Route element={<Outlet context={session} />}>
          <Route index element={<SessionsPage apiClient={apiClient} />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("SessionsPage", () => {
  it("lists granted scopes only for sessions that report them", async () => {
    renderPage([
      sessionInfo({
        id: "scoped",
        clientName: "Skywriter",
        scopes: ["atproto", "repo:app.bsky.feed.post?action=create"],
      }),
      sessionInfo({ id: "empty", clientName: "Empty", scopes: [] }),
      sessionInfo({
        id: "legacy",
        sessionType: "legacy",
        clientName: "Legacy",
        scopes: null,
      }),
    ]);

    await screen.findByText("Skywriter");
    const scopeLists = screen.getAllByRole("list", { name: "Scopes:" });
    expect(scopeLists).toHaveLength(1);
    expect(
      within(scopeLists[0])
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["atproto", "repo:app.bsky.feed.post?action=create"]);
  });
});
