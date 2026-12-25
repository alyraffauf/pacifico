import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VerifyPage } from "./VerifyPage.tsx";

const mocks = vi.hoisted(() => ({
  describeServer: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  checkChannelVerified: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  verifyToken: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock("../lib/api.ts", () => ({
  ApiError: class ApiError extends Error {},
  api: mocks,
}));

const authMocks = vi.hoisted(() => ({
  confirmSignup: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  resendVerification: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock("../lib/auth.ts", () => authMocks);

vi.mock("../hooks/useAuthState.ts", () => ({
  useAuthState: () => ({ kind: "unauthenticated" }),
}));

describe("verification page", () => {
  beforeEach(() => {
    localStorage.clear();
    authMocks.resendVerification.mockReset();
    authMocks.resendVerification.mockResolvedValue({ ok: true });
    mocks.describeServer.mockResolvedValue({
      telegramBotUsername: "tranquil_bot",
    });
    mocks.checkChannelVerified.mockResolvedValue({ verified: false });
    mocks.verifyToken.mockResolvedValue({
      purpose: "signup",
      channel: "email",
    });
  });

  it("recognizes a completed email authorization link", () => {
    render(
      <MemoryRouter
        initialEntries={["/app/verify?type=email-authorize-success"]}
      >
        <VerifyPage />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("heading", { name: "Email change authorized" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to settings" }),
    ).toHaveAttribute("href", "/app/settings");
  });

  it("automatically submits a token link that includes its identifier", async () => {
    render(
      <MemoryRouter
        initialEntries={[
          "/app/verify?token=test-token&identifier=alice%40example.com",
        ]}
      >
        <VerifyPage />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(mocks.verifyToken).toHaveBeenCalledWith(
        "test-token",
        "alice@example.com",
        undefined,
      ),
    );
    expect(
      await screen.findByText("Verification complete for email."),
    ).toBeInTheDocument();
  });

  it("restores signup verification from query parameters and uses the bot flow", async () => {
    render(
      <MemoryRouter
        initialEntries={[
          "/app/verify?did=did%3Aplc%3Aalice&handle=alice.example.com&channel=telegram",
        ]}
      >
        <VerifyPage />
      </MemoryRouter>,
    );
    expect(
      await screen.findByRole("link", { name: "Open Telegram to verify" }),
    ).toHaveAttribute(
      "href",
      "https://t.me/tranquil_bot?start=alice_example_com",
    );
    expect(
      JSON.parse(
        localStorage.getItem("tranquil_pds_pending_verification") ?? "null",
      ),
    ).toEqual({
      did: "did:plc:alice",
      handle: "alice.example.com",
      channel: "telegram",
    });
    expect(
      screen.queryByLabelText("Verification code"),
    ).not.toBeInTheDocument();
  });

  it("opens token verification from a type=token link without a token", () => {
    render(
      <MemoryRouter initialEntries={["/app/verify?type=token"]}>
        <VerifyPage />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("heading", { name: "Verify a token" }),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText("Email or account identifier"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Resend code" }),
    ).not.toBeInTheDocument();
  });

  it("resends a token verification code to the DID in the link", async () => {
    render(
      <MemoryRouter
        initialEntries={["/app/verify?type=token&did=did%3Aplc%3Aalice"]}
      >
        <VerifyPage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Resend code" }));
    await waitFor(() =>
      expect(authMocks.resendVerification).toHaveBeenCalledWith(
        "did:plc:alice",
      ),
    );
    expect(
      await screen.findByText("A new verification code was sent."),
    ).toBeInTheDocument();
  });

  it("waits for the user to submit a manually entered token", async () => {
    render(
      <MemoryRouter initialEntries={["/app/verify?type=token"]}>
        <VerifyPage />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText("Email or account identifier"), {
      target: { value: "a" },
    });
    fireEvent.change(screen.getByLabelText("Verification code"), {
      target: { value: "1" },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocks.verifyToken).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    await waitFor(() =>
      expect(mocks.verifyToken).toHaveBeenCalledWith("1", "a", undefined),
    );
  });

  it("shows the token form even when a bot signup is pending", () => {
    localStorage.setItem(
      "tranquil_pds_pending_verification",
      JSON.stringify({
        did: "did:plc:bob",
        handle: "bob.example.com",
        channel: "telegram",
      }),
    );
    render(
      <MemoryRouter
        initialEntries={["/app/verify?type=token&did=did%3Aplc%3Aalice"]}
      >
        <VerifyPage />
      </MemoryRouter>,
    );
    expect(screen.getByLabelText("Verification code")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Resend code" }),
    ).toBeInTheDocument();
  });

  it("reports why a resend failed", async () => {
    authMocks.resendVerification.mockResolvedValue({
      ok: false,
      error: { type: "validation", message: "Account already verified" },
    });
    render(
      <MemoryRouter
        initialEntries={["/app/verify?type=token&did=did%3Aplc%3Aalice"]}
      >
        <VerifyPage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Resend code" }));
    expect(
      await screen.findByText("Account already verified"),
    ).toBeInTheDocument();
  });
});
