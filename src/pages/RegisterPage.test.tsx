import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RegisterPage } from "./RegisterPage.tsx";

const mocks = vi.hoisted(() => ({
  api: {
    describeServer: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    createAccount: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    createPasskeyAccount: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    createSession: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    confirmSignup: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    checkChannelVerified: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  },
  setSession: vi.fn<(session: unknown) => void>(),
  performPasskeyRegistration: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock("../lib/api.ts", () => ({
  ApiError: class ApiError extends Error {},
  api: mocks.api,
}));

vi.mock("../lib/auth.ts", () => ({ setSession: mocks.setSession }));

vi.mock("../lib/flows/perform-passkey-registration.ts", () => ({
  performPasskeyRegistration: mocks.performPasskeyRegistration,
}));

type FetchCall = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const requestUri = "urn:ietf:params:oauth:request_uri:abc";

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname + location.search}</p>;
}

function renderRegister(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/app/oauth/register" element={<RegisterPage />} />
        <Route path="/app/oauth/register-password" element={<RegisterPage />} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

function stubFetch(routes: Record<string, (init?: RequestInit) => Response>) {
  const fetchMock = vi.fn<FetchCall>(async (input, init) => {
    const url = String(input);
    const route = Object.keys(routes).find((prefix) => url.startsWith(prefix));
    if (!route) throw new Error(`Unexpected request: ${url}`);
    return routes[route]!(init);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function fillPasswordForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText("Handle"), "alice");
  await user.type(screen.getByLabelText("Password"), "password1");
  await user.type(screen.getByLabelText("Confirm password"), "password1");
  await user.type(screen.getByLabelText("Email"), "alice@example.com");
}

describe("registration page", () => {
  beforeEach(() => {
    mocks.api.describeServer.mockResolvedValue({
      availableUserDomains: ["pds.test"],
      inviteCodeRequired: false,
      did: "did:web:pds.test",
      availableCommsChannels: ["email"],
    });
    mocks.api.createAccount.mockResolvedValue({
      did: "did:plc:alice",
      handle: "alice.pds.test",
      accessJwt: "access",
      refreshJwt: "refresh",
      verificationRequired: false,
      verificationChannel: "email",
    });
  });

  it("signs in without verification when the server does not require it", async () => {
    stubFetch({
      "/oauth/sso/check-handle-available": () => json({ available: true }),
    });
    const user = userEvent.setup();
    renderRegister("/app/oauth/register-password");

    await fillPasswordForm(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByTestId("location")).toHaveTextContent(
      "/app/settings",
    );
    expect(mocks.api.confirmSignup).not.toHaveBeenCalled();
    expect(mocks.setSession).toHaveBeenCalledWith(
      expect.objectContaining({
        did: "did:plc:alice",
        accessJwt: "access",
        refreshJwt: "refresh",
      }),
    );
  });

  it("binds the account to the OAuth request and returns to sign-in when the server refuses", async () => {
    const fetchMock = stubFetch({
      "/oauth/sso/check-handle-available": () => json({ available: true }),
      "/oauth/register/complete": () =>
        json(
          {
            error: "login_required",
            error_description: "Please sign in.",
          },
          403,
        ),
    });
    const user = userEvent.setup();
    renderRegister(
      `/app/oauth/register-password?request_uri=${encodeURIComponent(requestUri)}`,
    );

    await fillPasswordForm(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByTestId("location")).toHaveTextContent(
      `/app/oauth/login?request_uri=${encodeURIComponent(requestUri)}`,
    );
    expect(mocks.api.createAccount).toHaveBeenCalledWith(
      expect.objectContaining({ requestUri }),
      undefined,
    );
    const completion = fetchMock.mock.calls.find(
      ([input]) => input === "/oauth/register/complete",
    );
    expect(JSON.parse(String(completion?.[1]?.body))).toMatchObject({
      request_uri: requestUri,
      did: "did:plc:alice",
    });
  });

  it("finishes a passkey account with its recovery credential when verification is off", async () => {
    vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});
    mocks.api.describeServer.mockResolvedValue({
      availableUserDomains: ["pds.test"],
      inviteCodeRequired: false,
      did: "did:web:pds.test",
      availableCommsChannels: ["email"],
      channelVerificationRequired: false,
    });
    mocks.api.createPasskeyAccount.mockResolvedValue({
      did: "did:plc:alice",
      handle: "alice.pds.test",
      setupToken: "setup",
    });
    mocks.performPasskeyRegistration.mockResolvedValue({
      appPassword: "recovery-password",
      appPasswordName: "recovery",
    });
    mocks.api.createSession.mockResolvedValue({
      accessJwt: "access",
      refreshJwt: "refresh",
    });
    stubFetch({
      "/oauth/sso/check-handle-available": () => json({ available: true }),
    });
    const user = userEvent.setup();
    renderRegister("/app/oauth/register");

    await user.type(await screen.findByLabelText("Handle"), "alice");
    await user.type(screen.getByLabelText("Email"), "alice@example.com");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    await user.click(
      await screen.findByRole("button", { name: "Create passkey" }),
    );
    await user.click(await screen.findByRole("button", { name: "I saved it" }));

    expect(await screen.findByTestId("location")).toHaveTextContent(
      "/app/settings",
    );
    expect(mocks.api.createSession).toHaveBeenCalledWith(
      "did:plc:alice",
      "recovery-password",
    );
    expect(mocks.api.confirmSignup).not.toHaveBeenCalled();
  });

  it("shows why the server rejects a reserved handle", async () => {
    const fetchMock = stubFetch({
      "/oauth/sso/check-handle-available": () =>
        json({ available: false, reason: "Reserved handle" }),
    });
    const user = userEvent.setup();
    renderRegister("/app/oauth/register-password");

    await user.type(await screen.findByLabelText("Handle"), "admin");

    expect(await screen.findByText("Reserved handle")).toBeInTheDocument();
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toBe(
      "/oauth/sso/check-handle-available?handle=admin&domain=pds.test",
    );

    await user.type(screen.getByLabelText("Password"), "password1");
    await user.type(screen.getByLabelText("Confirm password"), "password1");
    await user.type(screen.getByLabelText("Email"), "alice@example.com");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findAllByText("Reserved handle")).toHaveLength(2);
    expect(mocks.api.createAccount).not.toHaveBeenCalled();
  });
});
