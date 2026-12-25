import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api.ts";
import {
  unsafeAsAccessToken,
  unsafeAsDid,
  unsafeAsEmail,
  unsafeAsHandle,
  unsafeAsRefreshToken,
} from "../../lib/types/branded.ts";
import type { NotificationPrefs, Session } from "../../lib/types/api.ts";
import { DashboardPreview } from "../dev/DashboardPreview.tsx";
import {
  CommunicationPage,
  type CommunicationPageApi,
} from "./CommunicationPage.tsx";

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

function createApi(
  prefs: Partial<NotificationPrefs>,
  updateNotificationPrefs: CommunicationPageApi["updateNotificationPrefs"],
): CommunicationPageApi {
  return {
    async getNotificationPrefs() {
      return {
        preferredChannel: "email",
        email: unsafeAsEmail("alice@example.com"),
        discordUsername: null,
        discordVerified: false,
        telegramUsername: null,
        telegramVerified: false,
        signalUsername: null,
        signalVerified: false,
        ...prefs,
      };
    },
    async describeServer() {
      return {
        availableUserDomains: [".example.com"],
        inviteCodeRequired: false,
        did: "did:web:example.com",
        availableCommsChannels: ["email"],
      };
    },
    async getNotificationHistory() {
      return { notifications: [] };
    },
    updateNotificationPrefs,
    async checkChannelVerified() {
      return { verified: false };
    },
    async confirmChannelVerification() {
      return { success: true };
    },
  };
}

function renderPage(apiClient: CommunicationPageApi) {
  render(
    <DashboardPreview path="/app/communication" session={session}>
      <CommunicationPage
        apiClient={apiClient}
        refreshAccountSession={async () => undefined}
      />
    </DashboardPreview>,
  );
}

describe("CommunicationPage legacy login alerts", () => {
  it("restores the switch and shows the error when saving fails", async () => {
    const user = userEvent.setup();
    renderPage(
      createApi({ legacyLoginAlerts: true }, async () => {
        throw new ApiError(400, "InvalidRequest", "Server unavailable");
      }),
    );

    const toggle = await screen.findByRole("switch", {
      name: "Legacy login alerts",
    });
    await user.click(toggle);

    expect(await screen.findByText("Server unavailable")).toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-checked", "true");
  });

  it("hides the switch when the server does not report the preference", async () => {
    renderPage(
      createApi({}, async () => {
        throw new Error("unexpected update");
      }),
    );

    expect(await screen.findByText("Message history")).toBeInTheDocument();
    expect(screen.queryByText("Security alerts")).toBeNull();
  });
});
