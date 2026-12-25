import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { StrictMode } from "react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import { ensureRequestUri } from "../../lib/oauth.ts";
import { OAuthLoginPage } from "./OAuthLoginPage.tsx";

vi.mock("../../lib/oauth.ts", () => ({
  ensureRequestUri: vi.fn<typeof ensureRequestUri>(),
}));

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("OAuth login", () => {
  it("redirects delegated accounts before asking for a password", async () => {
    const requestUri = "urn:ietf:params:oauth:request_uri:test";
    window.history.replaceState(
      {},
      "",
      `/?request_uri=${encodeURIComponent(requestUri)}`,
    );
    const fetchMock = vi.fn<
      (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
    >(async (input) => {
      const url = String(input);
      if (url.startsWith("/oauth/authorize?"))
        return json({ client_name: "Test client" });
      if (url === "/oauth/sso/providers") return json({ providers: [] });
      if (url.startsWith("/oauth/security-status?")) {
        return json({ isDelegated: true, did: "did:plc:alice" });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MemoryRouter
        initialEntries={[
          `/app/oauth/login?request_uri=${encodeURIComponent(requestUri)}`,
        ]}
      >
        <Routes>
          <Route path="/app/oauth/login" element={<OAuthLoginPage />} />
          <Route
            path="/app/oauth/delegation"
            element={<h1>Delegation login</h1>}
          />
        </Routes>
      </MemoryRouter>,
    );

    await userEvent
      .setup()
      .type(screen.getByLabelText("Handle or email"), "alice.example.com");

    expect(
      await screen.findByRole("heading", { name: "Delegation login" }),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/oauth/security-status?identifier=alice.example.com",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("preserves Tranquil's pending verification data", async () => {
    const requestUri = "urn:ietf:params:oauth:request_uri:test";
    window.history.replaceState(
      {},
      "",
      `/?request_uri=${encodeURIComponent(requestUri)}`,
    );
    const fetchMock = vi.fn<
      (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
    >(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("/oauth/authorize?") && !init?.method) return json({});
      if (url === "/oauth/sso/providers") return json({ providers: [] });
      if (url.startsWith("/oauth/security-status?"))
        return json({ isDelegated: false });
      if (url === "/oauth/authorize" && init?.method === "POST") {
        return json(
          {
            error: "account_not_verified",
            did: "did:plc:alice",
            handle: "alice.example.com",
            channel: "email",
          },
          403,
        );
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MemoryRouter>
        <OAuthLoginPage />
      </MemoryRouter>,
    );

    const user = userEvent.setup();
    await user.type(
      screen.getByLabelText("Handle or email"),
      "alice.example.com",
    );
    await user.type(screen.getByLabelText("Password"), "password123");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      await screen.findByRole("link", { name: "Verify your account" }),
    ).toHaveAttribute(
      "href",
      `/app/verify?request_uri=${encodeURIComponent(requestUri)}`,
    );
    expect(
      JSON.parse(
        localStorage.getItem("tranquil_pds_pending_verification") ?? "null",
      ),
    ).toEqual({
      did: "did:plc:alice",
      handle: "alice.example.com",
      channel: "email",
    });
  });

  it("follows Tranquil's delegated-account redirect response", async () => {
    const requestUri = "urn:ietf:params:oauth:request_uri:test";
    window.history.replaceState(
      {},
      "",
      `/?request_uri=${encodeURIComponent(requestUri)}`,
    );
    const fetchMock = vi.fn<
      (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
    >(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("/oauth/authorize?") && !init?.method) {
        return json({ client_name: "Test client" });
      }
      if (url === "/oauth/sso/providers") return json({ providers: [] });
      if (url === "/oauth/authorize" && init?.method === "POST") {
        return json({
          next: "delegation",
          redirect: `/app/oauth/delegation?request_uri=${encodeURIComponent(requestUri)}&delegated_did=did%3Aplc%3Aalice`,
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MemoryRouter
        initialEntries={[
          `/app/oauth/login?request_uri=${encodeURIComponent(requestUri)}`,
        ]}
      >
        <Routes>
          <Route path="/app/oauth/login" element={<OAuthLoginPage />} />
          <Route
            path="/app/oauth/delegation"
            element={<h1>Delegation login</h1>}
          />
        </Routes>
      </MemoryRouter>,
    );

    const user = userEvent.setup();
    await user.type(
      screen.getByLabelText("Handle or email"),
      "alice.example.com",
    );
    await user.type(
      screen.getByLabelText("Password"),
      "not-used-for-delegation",
    );
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      await screen.findByRole("heading", { name: "Delegation login" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/oauth/authorize",
        expect.objectContaining({ method: "POST" }),
      ),
    );
  });
});

describe("OAuth login request bootstrap", () => {
  it("requests one fresh request_uri when the page has none", async () => {
    window.history.replaceState({}, "", "/app/oauth/login");
    vi.mocked(ensureRequestUri).mockResolvedValue(null);
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    render(
      <StrictMode>
        <MemoryRouter>
          <OAuthLoginPage />
        </MemoryRouter>
      </StrictMode>,
    );

    await waitFor(() => expect(ensureRequestUri).toHaveBeenCalledWith(""));
    // StrictMode re-runs effects; a second PAR request would replace the
    // OAuth state saved for the first redirect.
    expect(ensureRequestUri).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringMatching(/^\/oauth\/authorize\?/),
      expect.anything(),
    );
  });
});

describe("OAuth login automatic passkey prompt", () => {
  const requestUri = "urn:ietf:params:oauth:request_uri:auto";
  const passkeyOptions = {
    publicKey: { challenge: "AAAA", allowCredentials: [] },
  };
  const credential = {
    id: "credential-id",
    type: "public-key",
    rawId: new ArrayBuffer(4),
    response: {
      clientDataJSON: new ArrayBuffer(4),
      authenticatorData: new ArrayBuffer(4),
      signature: new ArrayBuffer(4),
      userHandle: null,
    },
  };

  type Handler = (init?: RequestInit) => Promise<Response>;
  type CredentialsGet = (
    options?: CredentialRequestOptions,
  ) => Promise<Credential | null>;

  function setup({
    authorize = { auto_prompt_passkey: true },
    authorizeResponse = async () => json(authorize),
    delegated = false,
    providers = [],
    passkeyStart = async () => json({ options: passkeyOptions }),
    passkeyFinish = async () => json({ needs_totp: true }),
    credentialsGet = vi.fn<CredentialsGet>(
      (options?: CredentialRequestOptions) =>
        new Promise<Credential | null>((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    ),
    query = "",
  }: {
    authorize?: Record<string, unknown>;
    authorizeResponse?: () => Promise<Response>;
    delegated?: boolean;
    providers?: { provider: string; name: string; icon: string }[];
    passkeyStart?: Handler;
    passkeyFinish?: Handler;
    credentialsGet?: Mock<CredentialsGet>;
    query?: string;
  } = {}) {
    const search = `?request_uri=${encodeURIComponent(requestUri)}${query}`;
    window.history.replaceState({}, "", `/app/oauth/login${search}`);
    const fetchMock = vi.fn<
      (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
    >(async (input, init) => {
      const url = String(input);
      if (url.startsWith("/oauth/authorize?")) return authorizeResponse();
      if (url === "/oauth/sso/providers") return json({ providers });
      if (url.startsWith("/oauth/security-status?"))
        return json(
          delegated
            ? { isDelegated: true, did: "did:plc:alice" }
            : { isDelegated: false },
        );
      if (url === "/oauth/authorize" && init?.method === "POST")
        return new Promise<Response>(() => undefined);
      if (url === "/oauth/passkey/start") return passkeyStart(init);
      if (url === "/oauth/passkey/finish") return passkeyFinish(init);
      if (url === "/oauth/sso/initiate")
        return new Promise<Response>(() => undefined);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});
    Object.defineProperty(navigator, "credentials", {
      configurable: true,
      value: { get: credentialsGet },
    });

    render(
      <MemoryRouter initialEntries={[`/app/oauth/login${search}`]}>
        <Routes>
          <Route path="/app/oauth/login" element={<OAuthLoginPage />} />
          <Route path="/app/oauth/totp" element={<h1>TOTP step</h1>} />
          <Route
            path="/app/oauth/delegation"
            element={<h1>Delegation login</h1>}
          />
        </Routes>
      </MemoryRouter>,
    );

    const passkeyStarts = () =>
      fetchMock.mock.calls.filter(([url]) => url === "/oauth/passkey/start");
    return { fetchMock, credentialsGet, passkeyStarts };
  }

  function lastSignal(
    credentialsGet: ReturnType<typeof setup>["credentialsGet"],
  ): AbortSignal {
    const signal = credentialsGet.mock.lastCall?.[0]?.signal;
    if (!signal) throw new Error("navigator.credentials.get had no signal");
    return signal;
  }

  afterEach(() => {
    Reflect.deleteProperty(navigator, "credentials");
  });

  it("prompts for a passkey on arrival and finishes sign-in", async () => {
    const credentialsGet = vi.fn<CredentialsGet>(
      async () => credential as unknown as Credential,
    );
    const { fetchMock } = setup({ credentialsGet });

    expect(
      await screen.findByRole("heading", { name: "TOTP step" }),
    ).toBeInTheDocument();
    const startCall = fetchMock.mock.calls.find(
      ([url]) => url === "/oauth/passkey/start",
    );
    expect(JSON.parse(String(startCall?.[1]?.body))).toEqual({
      request_uri: requestUri,
    });
    expect(lastSignal(credentialsGet)).toBeInstanceOf(AbortSignal);
    expect(fetchMock).toHaveBeenCalledWith(
      "/oauth/passkey/finish",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it.each([
    ["auto_prompt_passkey is false", { auto_prompt_passkey: false }, ""],
    ["auto_prompt_passkey is absent", {}, ""],
    [
      "the URL carries an error",
      { auto_prompt_passkey: true },
      "&error=access_denied",
    ],
  ])("does not prompt when %s", async (_name, flags, query) => {
    const { fetchMock, credentialsGet } = setup({
      authorize: { ...flags, client_name: "Example app" },
      query,
    });

    // The client name renders from the same response that would start the
    // prompt, so the decision has been made by now.
    expect(await screen.findByText("Example app")).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(credentialsGet).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/oauth/passkey/start",
      expect.anything(),
    );
  });

  it("stays silent when the automatic prompt is dismissed", async () => {
    const credentialsGet = vi.fn<CredentialsGet>(async () => {
      throw new DOMException("Dismissed", "NotAllowedError");
    });
    setup({ credentialsGet });

    await waitFor(() => expect(credentialsGet).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/Dismissed/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Use a passkey/ })).toBeEnabled();
  });

  it("cancels the automatic prompt when the user types a handle", async () => {
    const { credentialsGet } = setup();
    await waitFor(() => expect(credentialsGet).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: /Use a passkey/ })).toBeEnabled();

    await userEvent.setup().type(screen.getByLabelText("Handle or email"), "a");

    expect(lastSignal(credentialsGet).aborted).toBe(true);
    expect(screen.queryByText(/Aborted/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Use a passkey/ })).toBeEnabled();
  });

  it("cancels the automatic prompt when the user picks SSO", async () => {
    const { credentialsGet, fetchMock } = setup({
      providers: [{ provider: "github", name: "GitHub", icon: "github" }],
    });
    await waitFor(() => expect(credentialsGet).toHaveBeenCalled());

    await userEvent
      .setup()
      .click(
        await screen.findByRole("button", { name: "Continue with GitHub" }),
      );

    expect(lastSignal(credentialsGet).aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "/oauth/sso/initiate",
      expect.objectContaining({ method: "POST" }),
    );

    // While SSO is pending, a password submission must not start a second
    // sign-in.
    fireEvent.submit(screen.getByLabelText("Password").closest("form")!);
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/oauth/authorize",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("cancels the automatic prompt when a delegated account redirects", async () => {
    const { credentialsGet } = setup({
      authorize: { auto_prompt_passkey: true, login_hint: "alice.example.com" },
      delegated: true,
    });

    expect(
      await screen.findByRole("heading", { name: "Delegation login" }),
    ).toBeInTheDocument();
    expect(lastSignal(credentialsGet).aborted).toBe(true);
  });

  it("does not prompt when the user types while the challenge is loading", async () => {
    let releaseStart: (response: Response) => void = () => undefined;
    const { credentialsGet, passkeyStarts } = setup({
      passkeyStart: () =>
        new Promise<Response>((resolve) => {
          releaseStart = resolve;
        }),
    });
    await waitFor(() => expect(passkeyStarts()).toHaveLength(1));

    await userEvent.setup().type(screen.getByLabelText("Handle or email"), "a");
    releaseStart(json({ options: passkeyOptions }));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(credentialsGet).not.toHaveBeenCalled();
  });

  it("drops an automatic sign-in the user moved away from during verification", async () => {
    let releaseFinish: (response: Response) => void = () => undefined;
    const { fetchMock } = setup({
      credentialsGet: vi.fn<CredentialsGet>(
        async () => credential as unknown as Credential,
      ),
      passkeyFinish: () =>
        new Promise<Response>((resolve) => {
          releaseFinish = resolve;
        }),
    });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/oauth/passkey/finish",
        expect.anything(),
      ),
    );

    await userEvent.setup().type(screen.getByLabelText("Handle or email"), "b");
    releaseFinish(json({ needs_totp: true }));

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Use a passkey/ }),
      ).toBeEnabled(),
    );
    expect(
      screen.queryByRole("heading", { name: "TOTP step" }),
    ).not.toBeInTheDocument();
  });

  it("keeps a handle typed before the login hint arrives", async () => {
    let releaseAuthorize: (response: Response) => void = () => undefined;
    setup({
      authorizeResponse: () =>
        new Promise<Response>((resolve) => {
          releaseAuthorize = resolve;
        }),
    });
    const handle = screen.getByLabelText("Handle or email");

    await userEvent.setup().type(handle, "bob.example.com");
    releaseAuthorize(
      json({ login_hint: "alice.example.com", client_name: "Example app" }),
    );

    expect(await screen.findByText("Example app")).toBeInTheDocument();
    expect(handle).toHaveValue("bob.example.com");
  });

  it("cancels the automatic prompt when the page unmounts", async () => {
    const { credentialsGet } = setup();
    await waitFor(() => expect(credentialsGet).toHaveBeenCalled());

    cleanup();

    expect(lastSignal(credentialsGet).aborted).toBe(true);
  });

  it("starts a manual passkey request only after the automatic start settles", async () => {
    let releaseAutomaticStart: (response: Response) => void = () => undefined;
    const automaticStart = new Promise<Response>((resolve) => {
      releaseAutomaticStart = resolve;
    });
    let startCount = 0;
    const credentialsGet = vi.fn<CredentialsGet>(
      async (options?: CredentialRequestOptions) => {
        if (options?.signal) throw new Error("automatic prompt ran");
        return credential as unknown as Credential;
      },
    );
    const { passkeyStarts } = setup({
      credentialsGet,
      passkeyStart: async () => {
        startCount += 1;
        return startCount === 1
          ? automaticStart
          : json({ options: passkeyOptions });
      },
    });
    await waitFor(() => expect(passkeyStarts()).toHaveLength(1));

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Use a passkey/ }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(passkeyStarts()).toHaveLength(1);

    releaseAutomaticStart(json({ options: passkeyOptions }));

    expect(
      await screen.findByRole("heading", { name: "TOTP step" }),
    ).toBeInTheDocument();
    expect(passkeyStarts()).toHaveLength(2);
    expect(credentialsGet).toHaveBeenCalledTimes(1);
    expect(credentialsGet.mock.calls[0]?.[0]?.signal).toBeUndefined();
  });
});
