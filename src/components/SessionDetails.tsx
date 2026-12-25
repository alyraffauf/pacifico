import { formatDateTime } from "../lib/date.ts";
import { useTranslation } from "../lib/i18n.ts";
import type { SessionInfo } from "../lib/types/api.ts";
import { ScopeList } from "./ScopeList.tsx";

export function SessionDetails({ session }: { session: SessionInfo }) {
  const t = useTranslation();
  return (
    <>
      <span className="flex flex-wrap gap-x-2">
        <span>
          {t("sessions.created")} {formatDateTime(session.createdAt)}
        </span>
        <span>
          {t("sessions.expires")} {formatDateTime(session.expiresAt)}
        </span>
      </span>
      {session.scopes?.length ? (
        <div className="mt-2">
          <ScopeList scopes={session.scopes} label={t("sessions.scopes")} />
        </div>
      ) : null}
    </>
  );
}
