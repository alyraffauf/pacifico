import { useEffect, useMemo, useState } from "react";
import { joinHandle, normalizeUserDomain } from "../lib/handle-domain.ts";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { AuthLayout } from "../components/AuthLayout.tsx";
import {
  hasBotVerification,
  useBotVerificationPolling,
} from "../components/ChannelVerificationPrompt.tsx";
import { Alert, Button, Loading } from "../components/ui.tsx";
import { setSession } from "../lib/auth.ts";
import { api, ApiError } from "../lib/api.ts";
import {
  createServiceJwt,
  generateDidDocument,
  generateKeypair,
} from "../lib/crypto.ts";
import { performPasskeyRegistration } from "../lib/flows/perform-passkey-registration.ts";
import { getSiteHostname } from "../lib/site.ts";
import type {
  DidType,
  ServerDescription,
  VerificationChannel,
} from "../lib/types/api.ts";
import type { AccessToken, RefreshToken } from "../lib/types/branded.ts";
import {
  unsafeAsDid,
  unsafeAsEmail,
  unsafeAsHandle,
} from "../lib/types/branded.ts";
import {
  clearRegistrationState,
  loadRegistrationState,
  saveRegistrationState,
} from "../lib/registration/storage.ts";
import type {
  RegistrationStep,
  SessionState,
} from "../lib/registration/types.ts";
import { getPublicPdsEndpoint } from "../lib/pacifico/registration.ts";

import {
  AccountDetailsView,
  CredentialView,
  DidSetupView,
  VerificationView,
  IDLE_HANDLE_AVAILABILITY,
  type HandleAvailability,
  type RegistrationAccount as Account,
  type RegistrationFormState,
  type RegistrationMode as Mode,
  type RegistrationStepView as Step,
} from "./RegistrationViews.tsx";

const storedStepByPageStep: Record<Step, RegistrationStep> = {
  info: "info",
  key: "key-choice",
  document: "initial-did-doc",
  creating: "creating",
  passkey: "passkey",
  "app-password": "app-password",
  verify: "verify",
  "updated-document": "updated-did-doc",
};

function restorePageStep(step: RegistrationStep): Step {
  if (step === "key-choice") return "key";
  if (step === "initial-did-doc") return "document";
  if (step === "updated-did-doc" || step === "activating")
    return "updated-document";
  if (step === "redirect-to-dashboard") return "info";
  return step;
}

const HANDLE_CHECK_DELAY_MS = 400;

async function checkHandleAvailability(
  handle: string,
  domain: string,
  signal: AbortSignal,
): Promise<HandleAvailability> {
  try {
    const response = await fetch(
      `/oauth/sso/check-handle-available?${new URLSearchParams({ handle, domain })}`,
      { headers: { accept: "application/json" }, signal },
    );
    if (!response.ok) return { status: "idle" };
    const data = (await response.json()) as {
      available?: boolean;
      reason?: string;
    };
    if (data.available === true) return { status: "available" };
    if (data.available === false)
      return {
        status: "unavailable",
        reason: data.reason || "That handle is already taken.",
      };
    return { status: "idle" };
  } catch {
    return { status: "idle" };
  }
}

export function RegisterPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestUri = searchParams.get("request_uri") ?? undefined;
  const mode: Mode = location.pathname.includes("register-password")
    ? "password"
    : "passkey";
  const restored = useMemo(() => {
    const saved = loadRegistrationState();
    return saved?.mode === mode ? saved : null;
  }, [mode]);
  const [server, setServer] = useState<ServerDescription | null>(null);
  const [step, setStep] = useState<Step>(() =>
    restored ? restorePageStep(restored.step) : "info",
  );
  const [form, setForm] = useState<RegistrationFormState>(() => ({
    handle: restored?.info.handle ?? "",
    domain: restored?.pdsHostname ?? "",
    email: restored?.info.email ?? "",
    password: "",
    confirmPassword: "",
    inviteCode: restored?.info.inviteCode ?? "",
    didType: restored?.info.didType ?? ("plc" as DidType),
    externalDid: restored?.info.externalDid ?? "",
    channel:
      restored?.info.verificationChannel ?? ("email" as VerificationChannel),
    discord: restored?.info.discordUsername ?? "",
    telegram: restored?.info.telegramUsername ?? "",
    signal: restored?.info.signalUsername ?? "",
    passkeyName: "",
  }));
  const [keyMode, setKeyMode] = useState<"reserved" | "byod">(
    restored?.externalDidWeb.keyMode ?? "reserved",
  );
  const [reservedKey, setReservedKey] = useState<string | undefined>(
    restored?.externalDidWeb.reservedSigningKey,
  );
  const [privateKey, setPrivateKey] = useState<Uint8Array | undefined>(
    restored?.externalDidWeb.byodPrivateKey,
  );
  const [documentText, setDocumentText] = useState(
    restored?.externalDidWeb.updatedDidDocument ??
      restored?.externalDidWeb.initialDidDocument ??
      "",
  );
  const [account, setAccount] = useState<Account | null>(
    restored?.account ?? null,
  );
  const [registrationSession, setRegistrationSession] =
    useState<SessionState | null>(restored?.session ?? null);
  const [verificationCode, setVerificationCode] = useState("");
  const [confirmedSignup, setConfirmedSignup] = useState<SessionState | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [handleCheck, setHandleCheck] = useState<{
    key: string;
    availability: HandleAvailability;
  } | null>(null);

  useEffect(() => {
    void api
      .describeServer()
      .then((result) => {
        setServer(result);
        setForm((current) => ({
          ...current,
          domain:
            normalizeUserDomain(current.domain) ||
            result.availableUserDomains[0] ||
            getSiteHostname(),
        }));
      })
      .catch((caught) =>
        setError(
          caught instanceof Error
            ? caught.message
            : "Could not load server settings.",
        ),
      );
  }, []);
  useEffect(() => {
    // Once the account exists, keep "creating" so a reload offers recovery
    // instead of registering the same handle again.
    if (!server || step === "info" || (step === "creating" && !account)) return;
    saveRegistrationState(
      mode,
      storedStepByPageStep[step],
      form.domain,
      {
        handle: form.handle,
        email: form.email,
        inviteCode: form.inviteCode || undefined,
        didType: form.didType,
        externalDid: form.externalDid || undefined,
        verificationChannel: form.channel,
        discordUsername: form.discord || undefined,
        telegramUsername: form.telegram || undefined,
        signalUsername: form.signal || undefined,
      },
      {
        keyMode,
        reservedSigningKey: reservedKey,
        byodPrivateKey: privateKey,
        initialDidDocument: step === "document" ? documentText : undefined,
        updatedDidDocument:
          step === "updated-document" ? documentText : undefined,
      },
      account,
      registrationSession,
    );
  }, [
    account,
    documentText,
    form,
    keyMode,
    mode,
    privateKey,
    registrationSession,
    reservedKey,
    server,
    step,
  ]);
  const checkedHandle = form.handle.trim();
  const checkedDomain = normalizeUserDomain(form.domain);
  const fullHandle = checkedHandle
    ? joinHandle(checkedHandle, checkedDomain)
    : "";
  const handleCheckKey =
    step === "info" &&
    checkedHandle &&
    !checkedHandle.includes(".") &&
    checkedDomain
      ? joinHandle(checkedHandle, checkedDomain)
      : null;
  const handleAvailability: HandleAvailability =
    handleCheck && handleCheck.key === handleCheckKey
      ? handleCheck.availability
      : IDLE_HANDLE_AVAILABILITY;
  useEffect(() => {
    if (!handleCheckKey) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      setHandleCheck({
        key: handleCheckKey,
        availability: { status: "checking" },
      });
      void checkHandleAvailability(
        checkedHandle,
        checkedDomain,
        controller.signal,
      ).then((availability) => {
        if (!controller.signal.aborted)
          setHandleCheck({ key: handleCheckKey, availability });
      });
    }, HANDLE_CHECK_DELAY_MS);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [checkedDomain, checkedHandle, handleCheckKey]);
  const availableChannels = server?.availableCommsChannels ?? ["email"];
  const usesBotVerification = hasBotVerification(form.channel);

  useBotVerificationPolling(
    step === "verify" && Boolean(account && server) && usesBotVerification,
    async () => {
      if (!account) return false;
      return (await api.checkChannelVerified(account.did, form.channel))
        .verified;
    },
    async () => {
      if (!account) return;
      const credential =
        mode === "passkey" ? account.appPassword : form.password;
      if (!credential) return;
      const auth = await api.createSession(account.did, credential);
      await finishVerifiedAccount(auth);
    },
  );

  function message(caught: unknown) {
    return caught instanceof ApiError
      ? caught.message
      : caught instanceof Error
        ? caught.message
        : "The request failed.";
  }
  function validate() {
    if (!form.handle.trim() || form.handle.includes("."))
      return "Enter only the part of the handle before the domain.";
    if (mode === "password" && form.password.length < 8)
      return "Use at least eight characters for the password.";
    if (mode === "password" && form.password !== form.confirmPassword)
      return "The passwords do not match.";
    if (server?.inviteCodeRequired && !form.inviteCode.trim())
      return "An invite code is required.";
    if (
      form.didType === "web-external" &&
      !form.externalDid.trim().startsWith("did:web:")
    )
      return "Enter a valid did:web identifier.";
    const identifier =
      form.channel === "email" ? form.email : form[form.channel];
    if (!identifier.trim())
      return `Enter the ${form.channel === "email" ? "email address" : `${form.channel} username`} used for verification.`;
    return null;
  }

  async function submitInfo(event: React.FormEvent) {
    event.preventDefault();
    // The inline handle hint already explains why the handle is unavailable.
    if (handleAvailability.status === "unavailable") return;
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    if (mode === "passkey" && !globalThis.PublicKeyCredential) {
      setError("This browser does not support passkeys.");
      return;
    }
    setError(null);
    if (form.didType === "web-external") setStep("key");
    else await createAccount();
  }

  async function prepareExternalDid(nextMode: "reserved" | "byod") {
    setBusy(true);
    setError(null);
    setKeyMode(nextMode);
    try {
      let publicKey: string;
      if (nextMode === "reserved") {
        const result = await api.reserveSigningKey(
          unsafeAsDid(form.externalDid.trim()),
        );
        setReservedKey(result.signingKey);
        publicKey = result.signingKey.replace("did:key:", "");
      } else {
        const result = await generateKeypair();
        setPrivateKey(result.privateKey);
        publicKey = result.publicKeyMultibase;
      }
      if (!server) throw new Error("The server description is not available.");
      const doc = generateDidDocument(
        form.externalDid.trim(),
        publicKey,
        fullHandle,
        getPublicPdsEndpoint(server),
      );
      setDocumentText(JSON.stringify(doc, null, 2));
      setStep("document");
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy(false);
    }
  }

  function commonParams() {
    return {
      inviteCode: form.inviteCode.trim() || undefined,
      didType: form.didType,
      did:
        form.didType === "web-external"
          ? unsafeAsDid(form.externalDid.trim())
          : undefined,
      signingKey:
        form.didType === "web-external" && keyMode === "reserved"
          ? reservedKey
          : undefined,
      verificationChannel: form.channel,
      discordUsername: form.discord.trim() || undefined,
      telegramUsername: form.telegram.trim() || undefined,
      signalUsername: form.signal.trim() || undefined,
      requestUri,
    };
  }

  async function createAccount() {
    setBusy(true);
    setError(null);
    setStep("creating");
    try {
      const byodToken =
        form.didType === "web-external" && keyMode === "byod" && privateKey
          ? await createServiceJwt(
              privateKey,
              form.externalDid.trim(),
              server?.did ?? `did:web:${getSiteHostname()}`,
              "com.atproto.server.createAccount",
            )
          : undefined;
      if (mode === "password") {
        const result = await api.createAccount(
          {
            handle: fullHandle,
            email: form.email.trim(),
            password: form.password,
            ...commonParams(),
          },
          byodToken,
        );
        const nextAccount = { did: result.did, handle: result.handle };
        setAccount(nextAccount);
        if (result.verificationRequired === false) {
          const tokens =
            result.accessJwt && result.refreshJwt
              ? { accessJwt: result.accessJwt, refreshJwt: result.refreshJwt }
              : undefined;
          await completeWithoutVerification(nextAccount, form.password, tokens);
          return;
        }
        setStep("verify");
      } else {
        const result = await api.createPasskeyAccount(
          {
            handle: unsafeAsHandle(fullHandle),
            email: form.email.trim()
              ? unsafeAsEmail(form.email.trim())
              : undefined,
            ...commonParams(),
          },
          byodToken,
        );
        setAccount({
          did: result.did,
          handle: result.handle,
          setupToken: result.setupToken,
        });
        setStep("passkey");
      }
    } catch (caught) {
      setError(message(caught));
      setStep(form.didType === "web-external" ? "document" : "info");
    } finally {
      setBusy(false);
    }
  }

  async function createPasskey() {
    if (!account?.setupToken) return;
    setBusy(true);
    setError(null);
    try {
      const result = await performPasskeyRegistration(
        {
          startRegistration: () =>
            api.startPasskeyRegistrationForSetup(
              account.did,
              account.setupToken!,
              form.passkeyName.trim() || undefined,
            ),
          completeSetup: (credential, name) =>
            api.completePasskeySetup(
              account.did,
              account.setupToken!,
              credential,
              name,
            ),
        },
        form.passkeyName.trim() || undefined,
      );
      setAccount({ ...account, ...result });
      setStep("app-password");
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy(false);
    }
  }

  async function finishOAuth(nextAccount: Account) {
    if (!requestUri) {
      clearRegistrationState();
      navigate("/app/settings", { replace: true });
      return;
    }
    const response = await fetch("/oauth/register/complete", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        request_uri: requestUri,
        did: nextAccount.did,
        app_password:
          nextAccount.appPassword ??
          (mode === "password" ? form.password : undefined),
      }),
    });
    const result = (await response.json()) as {
      redirect_uri?: string;
      error_description?: string;
      error?: string;
    };
    if (!response.ok && result.error === "login_required") {
      clearRegistrationState();
      navigate(
        `/app/oauth/login?${new URLSearchParams({ request_uri: requestUri })}`,
        {
          replace: true,
        },
      );
      return;
    }
    if (!response.ok)
      throw new Error(
        result.error_description ??
          result.error ??
          "OAuth registration failed.",
      );
    clearRegistrationState();
    if (result.redirect_uri) globalThis.location.assign(result.redirect_uri);
    else navigate("/app/settings", { replace: true });
  }

  async function finishVerifiedAccount(
    auth: SessionState,
    verifiedAccount: Account | null = account,
  ) {
    if (!verifiedAccount) return;
    if (form.didType === "web-external" && keyMode === "byod") {
      setRegistrationSession({
        accessJwt: auth.accessJwt,
        refreshJwt: auth.refreshJwt,
      });
      const credentials = await api.getRecommendedDidCredentials(
        auth.accessJwt,
      );
      const key =
        credentials.verificationMethods?.atproto?.replace("did:key:", "") ?? "";
      if (!server) throw new Error("The server description is not available.");
      setDocumentText(
        JSON.stringify(
          generateDidDocument(
            form.externalDid.trim(),
            key,
            verifiedAccount.handle,
            getPublicPdsEndpoint(server),
          ),
          null,
          2,
        ),
      );
      setStep("updated-document");
      return;
    }
    if (form.didType === "web-external")
      await api.activateAccount(auth.accessJwt);
    setSession({ ...verifiedAccount, ...auth });
    await finishOAuth(verifiedAccount);
  }

  // Servers with the verification gate disabled return an already-verified
  // account. Calling confirmSignup on it fails, so sign in and finish directly.
  async function completeWithoutVerification(
    nextAccount: Account,
    credential: string | undefined,
    tokens?: { accessJwt: AccessToken; refreshJwt: RefreshToken },
  ) {
    setBusy(true);
    setError(null);
    try {
      if (!credential && !tokens)
        throw new Error("The account credential is not available.");
      const auth =
        tokens && form.didType !== "web-external"
          ? tokens
          : await api.createSession(nextAccount.did, credential!);
      await finishVerifiedAccount(auth, nextAccount);
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy(false);
    }
  }

  function continueAfterCredentialSaved() {
    if (account && server?.channelVerificationRequired === false)
      void completeWithoutVerification(account, account.appPassword);
    else setStep("verify");
  }

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    if (!account) return;
    setBusy(true);
    setError(null);
    try {
      // Tranquil rejects a second confirmSignup, so a retry after a later
      // failure reuses the first confirmation.
      const confirmed =
        confirmedSignup ??
        (await api.confirmSignup(account.did, verificationCode.trim()));
      setConfirmedSignup(confirmed);
      let auth = confirmed;
      if (form.didType === "web-external") {
        const credential =
          mode === "passkey" ? account.appPassword : form.password;
        if (!credential)
          throw new Error(
            "Enter the account password to continue this restored registration.",
          );
        auth = await api.createSession(account.did, credential);
      }
      await finishVerifiedAccount(auth);
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy(false);
    }
  }

  async function activate() {
    if (!account || !registrationSession) return;
    setBusy(true);
    try {
      await api.activateAccount(registrationSession.accessJwt);
      setSession({ ...account, ...registrationSession });
      await finishOAuth(account);
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy(false);
    }
  }

  if (!server)
    return (
      <AuthLayout title="Create an account">
        {error ? (
          <Alert tone="error">{error}</Alert>
        ) : (
          <Loading label="Loading server settings" />
        )}
      </AuthLayout>
    );
  return (
    <AuthLayout
      title={step === "verify" ? "Verify your account" : "Create an account"}
      description={step === "info" ? `Join ${getSiteHostname()}.` : undefined}
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {step === "info" ? (
        <AccountDetailsView
          mode={mode}
          form={form}
          setForm={setForm}
          server={server}
          availableChannels={availableChannels}
          fullHandle={fullHandle}
          handleAvailability={handleAvailability}
          busy={busy}
          onSubmit={submitInfo}
          onModeChange={(nextMode) =>
            navigate(
              `/app/oauth/register${nextMode === "password" ? "-password" : ""}${
                searchParams.toString() ? `?${searchParams}` : ""
              }`,
            )
          }
        />
      ) : null}
      {step === "key" || step === "document" || step === "updated-document" ? (
        <DidSetupView
          step={step}
          documentText={documentText}
          busy={busy}
          onChooseKey={(nextKeyMode) => void prepareExternalDid(nextKeyMode)}
          onBack={() => setStep("info")}
          onContinue={() =>
            step === "document" ? void createAccount() : void activate()
          }
        />
      ) : null}
      {step === "creating" ? (
        account && !busy ? (
          <div className="grid gap-4">
            {form.password ? (
              <Button
                onClick={() =>
                  void completeWithoutVerification(account, form.password)
                }
              >
                Try again
              </Button>
            ) : null}
            <Link
              className="text-center text-sm"
              to={
                requestUri
                  ? `/app/oauth/login?${new URLSearchParams({ request_uri: requestUri })}`
                  : "/app/login"
              }
              onClick={clearRegistrationState}
            >
              Sign in instead
            </Link>
          </div>
        ) : (
          <Loading label="Creating account" />
        )
      ) : null}
      {step === "passkey" || step === "app-password" ? (
        <CredentialView
          step={step}
          form={form}
          setForm={setForm}
          account={account}
          busy={busy}
          onCreatePasskey={() => void createPasskey()}
          onCredentialSaved={continueAfterCredentialSaved}
        />
      ) : null}
      {step === "verify" ? (
        <VerificationView
          form={form}
          setForm={setForm}
          account={account}
          server={server}
          usesBotVerification={usesBotVerification}
          restoredPasswordRequired={
            form.didType === "web-external" &&
            mode === "password" &&
            !form.password
          }
          verificationCode={verificationCode}
          busy={busy}
          onVerificationCodeChange={setVerificationCode}
          onSubmit={verify}
        />
      ) : null}
    </AuthLayout>
  );
}
