import { useMemo } from "react";
import {
  unsafeAsAccessToken,
  unsafeAsDid,
  unsafeAsEmail,
  unsafeAsHandle,
  unsafeAsISODate,
  unsafeAsRefreshToken,
} from "../../lib/types/branded.ts";
import type { ConnectedApp, Session } from "../../lib/types/api.ts";
import {
  ConnectedAppsPage,
  type ConnectedAppsPageApi,
} from "../dashboard/ConnectedAppsPage.tsx";
import { DashboardPreview } from "./DashboardPreview.tsx";

const previewSession: Session = {
  did: unsafeAsDid("did:plc:previewaccount"),
  handle: unsafeAsHandle("alice.pacifico.test"),
  accessJwt: unsafeAsAccessToken("preview-access-token"),
  refreshJwt: unsafeAsRefreshToken("preview-refresh-token"),
  contactKind: "email",
  email: unsafeAsEmail("alice@example.com"),
  emailConfirmed: true,
  accountKind: "active",
  isAdmin: false,
};

function createPreviewApi(): ConnectedAppsPageApi {
  let apps: ConnectedApp[] = [
    {
      clientId: "https://pacifico.test/oauth-client-metadata.json",
      clientName: "Pacifico Account",
      rememberedScopes: [],
      sessions: [
        {
          id: "session-current",
          sessionType: "oauth",
          clientName: "Pacifico Account",
          createdAt: unsafeAsISODate("2026-09-05T13:20:00.000Z"),
          expiresAt: unsafeAsISODate("2026-09-05T14:20:00.000Z"),
          isCurrent: true,
          scopes: ["atproto", "transition:generic"],
        },
      ],
    },
    {
      clientId: "https://skywriter.example/client-metadata.json",
      clientName: "Skywriter",
      rememberedScopes: [
        "atproto",
        "repo:app.bsky.feed.post?action=create",
        "repo:app.bsky.feed.like",
        "repo:app.bsky.graph.follow",
        "rpc:app.bsky.actor.getProfile?aud=did:web:api.bsky.app#bsky_appview",
        "blob:image/*",
        "account:email?action=read",
        "identity:handle",
      ],
      sessions: [
        {
          id: "session-skywriter",
          sessionType: "oauth",
          clientName: "Skywriter",
          createdAt: unsafeAsISODate("2026-09-03T18:10:00.000Z"),
          expiresAt: unsafeAsISODate("2026-09-10T18:10:00.000Z"),
          isCurrent: false,
          scopes: ["atproto", "repo:app.bsky.feed.post?action=create"],
        },
      ],
    },
    {
      clientId: "https://feeds.example/oauth/client.json",
      clientName: "Feed Reader",
      rememberedScopes: ["atproto", "transition:generic"],
      sessions: [],
    },
  ];

  function prune() {
    apps = apps.filter(
      (app) => app.rememberedScopes.length > 0 || app.sessions.length > 0,
    );
  }

  return {
    async listConnectedApps() {
      return { apps };
    },
    async revokeAppChoices(_token, clientId) {
      apps = apps.map((app) =>
        app.clientId === clientId ? { ...app, rememberedScopes: [] } : app,
      );
      prune();
      return { success: true };
    },
    async revokeSession(_token, sessionId) {
      apps = apps.map((app) => ({
        ...app,
        sessions: app.sessions.filter((session) => session.id !== sessionId),
      }));
      prune();
    },
  };
}

export function ConnectedAppsPreviewPage() {
  const apiClient = useMemo(() => createPreviewApi(), []);

  return (
    <DashboardPreview path="/app/dev/connected-apps" session={previewSession}>
      <ConnectedAppsPage
        apiClient={apiClient}
        signOut={async () => undefined}
        onCurrentSessionRevoked={() => undefined}
      />
    </DashboardPreview>
  );
}
