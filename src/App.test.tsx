import { act, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { initAuth } from "./lib/auth.ts";

vi.mock("./lib/auth.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./lib/auth.ts")>()),
  initAuth: vi.fn<typeof initAuth>(),
}));

vi.mock("./pages/LoginPage.tsx", () => ({
  LoginPage: () => <p>login page</p>,
}));
vi.mock("./pages/RegisterPage.tsx", () => ({
  RegisterPage: () => <p>register page</p>,
}));
vi.mock("./pages/AccountRecoveryPages.tsx", () => ({
  RecoverPasskeyPage: () => <p>recover page</p>,
  RequestPasskeyRecoveryPage: () => <p>recover page</p>,
  ResetPasswordPage: () => <p>recover page</p>,
}));
vi.mock("./pages/MigrationPage.tsx", () => ({
  MigrationPage: () => <p>migrate page</p>,
}));
vi.mock("./pages/oauth/OAuthLoginPage.tsx", () => ({
  OAuthLoginPage: () => <p>oauth page</p>,
}));
vi.mock("./pages/oauth/OAuthConsentPage.tsx", () => ({
  OAuthConsentPage: () => <p>oauth page</p>,
}));

let navigateTo: (path: string) => void = () => {};

function NavigationProbe() {
  const navigate = useNavigate();
  useEffect(() => {
    navigateTo = (path) => void navigate(path);
  }, [navigate]);
  return null;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <NavigationProbe />
    </MemoryRouter>,
  );
}

describe("App session restore", () => {
  beforeEach(() => {
    vi.mocked(initAuth).mockResolvedValue({ oauthLoginCompleted: false });
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });

  it.each([
    ["/", "Personal data server"],
    ["/app/register", "register page"],
    ["/app/reset-password", "recover page"],
    ["/app/recover-passkey", "recover page"],
    ["/app/request-passkey-recovery", "recover page"],
    ["/app/oauth/login?request_uri=urn:test", "oauth page"],
    ["/app/oauth/consent?request_uri=urn:test", "oauth page"],
    ["/app/migrate?code=abc&state=xyz", "migrate page"],
    ["/app/oauth/consent?code=&state=xyz", "oauth page"],
  ])("does not restore the session on %s", async (path, text) => {
    renderAt(path);

    await screen.findAllByText(new RegExp(text, "i"));
    expect(initAuth).not.toHaveBeenCalled();
  });

  it("restores the session when an OAuth callback lands on a standalone route", async () => {
    renderAt("/app/oauth/consent?code=abc&state=xyz");

    await screen.findByText("oauth page");
    expect(initAuth).toHaveBeenCalledTimes(1);
  });

  it("restores the session once after navigating from the landing page to login", async () => {
    renderAt("/");
    expect(initAuth).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("link", { name: /sign in/i }));
    await screen.findByText("login page");
    expect(initAuth).toHaveBeenCalledTimes(1);

    act(() => navigateTo("/app/settings"));
    act(() => navigateTo("/app/security"));
    expect(initAuth).toHaveBeenCalledTimes(1);
  });

  it.each(["/app/settings", "/app/Settings/", "/app/", "/app/missing"])(
    "restores the session on dashboard route %s",
    (path) => {
      renderAt(path);

      expect(initAuth).toHaveBeenCalledTimes(1);
    },
  );
});
