import { useCallback, useState } from "react";
import {
  Alert,
  Button,
  DashboardPage,
  SettingsContent,
  SettingsItem,
  SettingsSection,
  Textarea,
} from "../../components/ui.tsx";
import { useAsync } from "../../hooks/useAsync.ts";
import { useSession } from "../../hooks/useSession.ts";
import { api, ApiError } from "../../lib/api.ts";
import { useTranslation } from "../../lib/i18n.ts";
import type { VerificationMethod } from "../../lib/api.ts";

type DidDocumentUpdate = Parameters<typeof api.updateDidDocument>[1];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

// Only the PDS endpoint is sent, so other services may use any endpoint shape.
function isService(
  value: unknown,
): value is { id: string; serviceEndpoint: unknown } {
  return isRecord(value) && isString(value.id);
}

// The PDS stores verification method ids as fragments and prefixes the DID
// when it renders the document, so a full `did:web:...#key` id would come
// back as `did:web:...#did:web:...#key`. Strip every leading copy of the
// account DID so ids already doubled by an earlier save are repaired too.
// Returns null for an id that names a different DID or no key at all.
function toFragmentId(id: string, did: string): string | null {
  let fragment = id.startsWith(`${did}#`) ? id.slice(did.length) : id;
  while (fragment.startsWith(`#${did}#`)) {
    fragment = fragment.slice(did.length + 1);
  }
  if (
    fragment === "" ||
    fragment === "#" ||
    fragment.startsWith("did:") ||
    fragment.startsWith("#did:")
  ) {
    return null;
  }
  return fragment;
}

function toVerificationMethod(
  value: unknown,
  did: string,
): VerificationMethod | null {
  if (
    !isRecord(value) ||
    !isString(value.id) ||
    !isString(value.type) ||
    !isString(value.publicKeyMultibase)
  ) {
    return null;
  }
  const id = toFragmentId(value.id, did);
  return id === null
    ? null
    : { id, type: value.type, publicKeyMultibase: value.publicKeyMultibase };
}

function buildDidDocumentUpdate(
  source: string,
  did: string,
): DidDocumentUpdate | null {
  let document: unknown;
  try {
    document = JSON.parse(source);
  } catch {
    return null;
  }
  if (
    !isRecord(document) ||
    !Array.isArray(document.alsoKnownAs) ||
    !document.alsoKnownAs.every(isString) ||
    !Array.isArray(document.verificationMethod) ||
    !Array.isArray(document.service) ||
    !document.service.every(isService)
  ) {
    return null;
  }
  const verificationMethods: VerificationMethod[] = [];
  for (const value of document.verificationMethod) {
    const method = toVerificationMethod(value, did);
    if (!method) {
      return null;
    }
    verificationMethods.push(method);
  }
  const atprotoService = document.service.find((service) =>
    service.id.endsWith("#atproto_pds"),
  );
  let serviceEndpoint: string | undefined;
  if (atprotoService) {
    if (!isString(atprotoService.serviceEndpoint)) {
      return null;
    }
    serviceEndpoint = atprotoService.serviceEndpoint;
  }
  return {
    alsoKnownAs: document.alsoKnownAs,
    verificationMethods,
    serviceEndpoint,
  };
}

export function DidDocumentPage() {
  const t = useTranslation();
  const session = useSession();
  const loadDocument = useCallback(
    () => api.getDidDocument(session.accessJwt),
    [session.accessJwt],
  );
  const document = useAsync(loadDocument);
  const [source, setSource] = useState<string | null>(null);
  const [message, setMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  const documentSource =
    source ?? (document.data ? JSON.stringify(document.data, null, 2) : "");

  async function save() {
    setMessage(null);
    const update = buildDidDocumentUpdate(documentSource, session.did);
    if (!update) {
      setMessage({ tone: "error", text: t("didEditor.invalidDocument") });
      return;
    }
    setSaving(true);
    try {
      await api.updateDidDocument(session.accessJwt, update);
      setMessage({ tone: "success", text: t("didEditor.success") });
      await document.reload();
      setSource(null);
    } catch (caught) {
      setMessage({
        tone: "error",
        text:
          caught instanceof ApiError || caught instanceof Error
            ? caught.message
            : t("didEditor.saveFailed"),
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <DashboardPage
      title={t("dashboard.navDidDocument")}
      description={t("didEditor.helpText")}
      actions={
        <Button
          onClick={() => void save()}
          disabled={saving || !documentSource}
        >
          {saving ? t("common.saving") : t("didEditor.save")}
        </Button>
      }
      busy={document.loading && !document.data}
    >
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      {document.error ? <Alert tone="error">{document.error}</Alert> : null}
      <SettingsSection title={t("didEditor.preview")}>
        {document.loading && !document.data ? (
          <SettingsItem title={t("common.loading")} />
        ) : document.data ? (
          <SettingsContent>
            <Textarea
              value={documentSource}
              onChange={(event) => setSource(event.target.value)}
              className="min-h-[32rem] bg-ctp-crust"
              spellCheck={false}
              aria-label={t("didEditor.preview")}
            />
          </SettingsContent>
        ) : (
          <SettingsItem title={t("didEditor.loadFailed")} />
        )}
      </SettingsSection>
    </DashboardPage>
  );
}
