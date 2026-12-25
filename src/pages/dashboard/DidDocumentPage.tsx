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
import type {
  DidDocument,
  ServiceEndpoint,
  VerificationMethod,
} from "../../lib/types/api.ts";

type DidDocumentUpdate = Parameters<typeof api.updateDidDocument>[1];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isVerificationMethod(value: unknown): value is VerificationMethod {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.type === "string" &&
    typeof value.publicKeyMultibase === "string"
  );
}

function isServiceEndpoint(value: unknown): value is ServiceEndpoint {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.serviceEndpoint === "string"
  );
}

function parseDidDocument(source: string): DidDocument | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return null;
  }
  if (
    !isRecord(parsed) ||
    !Array.isArray(parsed.alsoKnownAs) ||
    !parsed.alsoKnownAs.every((entry) => typeof entry === "string") ||
    !Array.isArray(parsed.verificationMethod) ||
    !parsed.verificationMethod.every(isVerificationMethod) ||
    !Array.isArray(parsed.service) ||
    !parsed.service.every(isServiceEndpoint)
  ) {
    return null;
  }
  return parsed as unknown as DidDocument;
}

// The PDS stores verification method ids as fragments and prefixes the DID
// when it renders the document, so a full `did:web:...#key` id would come
// back as `did:web:...#did:web:...#key`.
function toFragmentId(id: string, did: string): string {
  return id.startsWith(`${did}#`) ? id.slice(did.length) : id;
}

function buildDidDocumentUpdate(
  source: string,
  did: string,
): DidDocumentUpdate | null {
  const document = parseDidDocument(source);
  if (!document) {
    return null;
  }
  const atprotoService = document.service.find((service) =>
    service.id.endsWith("#atproto_pds"),
  );
  return {
    alsoKnownAs: document.alsoKnownAs,
    verificationMethods: document.verificationMethod.map((method) => ({
      ...method,
      id: toFragmentId(method.id, did),
    })),
    serviceEndpoint: atprotoService?.serviceEndpoint,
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
