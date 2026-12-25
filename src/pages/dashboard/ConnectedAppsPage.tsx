import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ScopeList } from "../../components/ScopeList.tsx";
import {
  Alert,
  Button,
  DashboardPage,
  SettingsDialog,
  SettingsItem,
  SettingsSection,
  SettingsTag,
} from "../../components/ui.tsx";
import { useAsync } from "../../hooks/useAsync.ts";
import { useSession } from "../../hooks/useSession.ts";
import { api } from "../../lib/api.ts";
import { logout } from "../../lib/auth.ts";
import { formatDateTime } from "../../lib/date.ts";
import { useTranslation } from "../../lib/i18n.ts";
import type { ConnectedApp, SessionInfo } from "../../lib/types/api.ts";

export type ConnectedAppsPageApi = Pick<
  typeof api,
  "listConnectedApps" | "revokeAppChoices" | "revokeSession"
>;

interface ConnectedAppsPageProps {
  apiClient?: ConnectedAppsPageApi;
  signOut?: () => Promise<unknown>;
  onCurrentSessionRevoked?: () => void;
}

type PendingRevocation =
  | { kind: "choices"; app: ConnectedApp }
  | { kind: "session"; app: ConnectedApp; session: SessionInfo };

export function ConnectedAppsPage({
  apiClient = api,
  signOut = logout,
  onCurrentSessionRevoked,
}: ConnectedAppsPageProps = {}) {
  const session = useSession();
  const t = useTranslation();
  const navigate = useNavigate();
  const loadApps = useCallback(
    () => apiClient.listConnectedApps(session.accessJwt),
    [apiClient, session.accessJwt],
  );
  const resource = useAsync(loadApps);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [mutationNotice, setMutationNotice] = useState<string | null>(null);
  const [mutating, setMutating] = useState(false);
  const [pending, setPending] = useState<PendingRevocation | null>(null);

  function requestRevocation(next: PendingRevocation) {
    setMutationError(null);
    setMutationNotice(null);
    setPending(next);
  }

  function closeDialog() {
    if (mutating) return;
    setPending(null);
    setMutationError(null);
  }

  async function revokeChoices(app: ConnectedApp) {
    setMutating(true);
    setMutationError(null);
    try {
      await apiClient.revokeAppChoices(session.accessJwt, app.clientId);
      await resource.reload();
      setPending(null);
      setMutationNotice(t("connectedApps.choicesRevoked"));
    } catch (caught) {
      setMutationError(
        caught instanceof Error
          ? caught.message
          : t("connectedApps.failedToRevoke"),
      );
    } finally {
      setMutating(false);
    }
  }

  async function revokeSession(sessionToRevoke: SessionInfo) {
    setMutating(true);
    setMutationError(null);
    try {
      await apiClient.revokeSession(session.accessJwt, sessionToRevoke.id);
      if (sessionToRevoke.isCurrent) {
        await signOut();
        setPending(null);
        if (onCurrentSessionRevoked) {
          onCurrentSessionRevoked();
          await resource.reload();
        } else {
          navigate("/app/login", { replace: true });
        }
      } else {
        await resource.reload();
        setPending(null);
      }
      setMutationNotice(t("sessions.sessionRevoked"));
    } catch (caught) {
      setMutationError(
        caught instanceof Error ? caught.message : t("sessions.failedToRevoke"),
      );
    } finally {
      setMutating(false);
    }
  }

  const title = t("dashboard.navConnectedApps");
  const description = t("connectedApps.description");

  if (resource.loading && !resource.data) {
    return (
      <DashboardPage title={title} description={description} busy>
        <SettingsSection title={title} titleHidden>
          <SettingsItem title={t("common.loading")} />
          <SettingsItem title={t("common.loading")} />
        </SettingsSection>
      </DashboardPage>
    );
  }

  if (!resource.data) {
    return (
      <DashboardPage title={title} description={description}>
        <Alert tone="error">
          {resource.error ?? t("connectedApps.failedToLoad")}
        </Alert>
      </DashboardPage>
    );
  }

  const dialogOpen = pending !== null;
  const dialogTitle =
    pending?.kind === "choices"
      ? t("connectedApps.revokeChoices")
      : pending?.session.isCurrent
        ? t("sessions.signOut")
        : t("sessions.revoke");
  const dialogDescription = pending
    ? pending.kind === "choices"
      ? t("connectedApps.revokeConfirm", { app: pending.app.clientName })
      : t(
          pending.session.isCurrent
            ? "sessions.revokeCurrentConfirm"
            : "sessions.revokeConfirm",
        )
    : undefined;

  return (
    <DashboardPage title={title} description={description}>
      {resource.error ? <Alert tone="error">{resource.error}</Alert> : null}
      {mutationError && !dialogOpen ? (
        <Alert tone="error">{mutationError}</Alert>
      ) : null}
      {mutationNotice ? <Alert tone="success">{mutationNotice}</Alert> : null}

      {resource.data.apps.length === 0 ? (
        <SettingsSection title={title} titleHidden>
          <SettingsItem title={t("connectedApps.noApps")} />
        </SettingsSection>
      ) : (
        resource.data.apps.map((app) => (
          <SettingsSection
            key={app.clientId}
            title={app.clientName}
            description={app.clientId}
          >
            <SettingsItem
              title={t("connectedApps.rememberedChoices")}
              description={
                app.rememberedScopes.length === 0 ? (
                  t("connectedApps.noRememberedChoices")
                ) : (
                  <div className="mt-2">
                    <ScopeList
                      scopes={app.rememberedScopes}
                      label={t("connectedApps.rememberedChoices")}
                    />
                  </div>
                )
              }
              action={
                app.rememberedScopes.length === 0 ? undefined : (
                  <Button
                    type="button"
                    variant="dangerOutline"
                    size="compact"
                    disabled={mutating}
                    aria-haspopup="dialog"
                    aria-label={t("connectedApps.revokeChoicesFor", {
                      app: app.clientName,
                    })}
                    onClick={() => requestRevocation({ kind: "choices", app })}
                  >
                    {t("connectedApps.revoke")}
                  </Button>
                )
              }
            />
            {app.sessions.length === 0 ? (
              <SettingsItem
                title={t("dashboard.navSessions")}
                description={t("sessions.noSessions")}
              />
            ) : (
              app.sessions.map((item) => (
                <SettingsItem
                  key={item.id}
                  title={
                    <span className="flex flex-wrap items-center gap-2">
                      <span>{t("sessions.session")}</span>
                      {item.isCurrent ? (
                        <SettingsTag tone="accent">
                          {t("sessions.current")}
                        </SettingsTag>
                      ) : null}
                    </span>
                  }
                  description={
                    <>
                      <span className="flex flex-wrap gap-x-2">
                        <span>
                          {t("sessions.created")}{" "}
                          {formatDateTime(item.createdAt)}
                        </span>
                        <span>
                          {t("sessions.expires")}{" "}
                          {formatDateTime(item.expiresAt)}
                        </span>
                      </span>
                      {item.scopes?.length ? (
                        <div className="mt-2">
                          <ScopeList
                            scopes={item.scopes}
                            label={t("sessions.scopes")}
                          />
                        </div>
                      ) : null}
                    </>
                  }
                  action={
                    <Button
                      type="button"
                      variant={item.isCurrent ? "secondary" : "dangerOutline"}
                      size="compact"
                      disabled={mutating}
                      aria-haspopup="dialog"
                      onClick={() =>
                        requestRevocation({
                          kind: "session",
                          app,
                          session: item,
                        })
                      }
                    >
                      {item.isCurrent
                        ? t("sessions.signOut")
                        : t("sessions.revoke")}
                    </Button>
                  }
                />
              ))
            )}
          </SettingsSection>
        ))
      )}

      <SettingsDialog
        open={dialogOpen}
        title={dialogTitle}
        description={dialogDescription}
        maxWidth="sm"
        closeDisabled={mutating}
        onClose={closeDialog}
      >
        {mutationError ? (
          <div className="mb-4">
            <Alert tone="error">{mutationError}</Alert>
          </div>
        ) : null}
        {pending?.kind === "session" ? (
          <p className="mb-5 text-sm text-ctp-subtext0">
            {pending.app.clientName}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            disabled={mutating}
            onClick={closeDialog}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            variant="dangerOutline"
            disabled={mutating}
            onClick={() => {
              if (!pending) return;
              if (pending.kind === "choices") {
                void revokeChoices(pending.app);
                return;
              }
              void revokeSession(pending.session);
            }}
          >
            {pending?.kind === "choices"
              ? t("connectedApps.revoke")
              : dialogTitle}
          </Button>
        </div>
      </SettingsDialog>
    </DashboardPage>
  );
}
