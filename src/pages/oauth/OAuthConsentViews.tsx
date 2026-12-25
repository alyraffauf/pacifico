import {
  Fragment,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { AuthLayout } from "../../components/AuthLayout.tsx";
import { Alert, Button, Card, Loading } from "../../components/ui.tsx";
import {
  hasGranularScopes,
  scopeLines,
  unavailableReasonKey,
  type ConsentData,
  type ConsentPermissionSet,
  type ConsentScope,
  type FailedPermissionSet,
  type RejectedScope,
  type ScopeLine,
} from "../../lib/pacifico/consent.ts";
import {
  groupByPrefix,
  groupByResource,
  resourceOrder,
  type PrefixGroup,
  type RowLabel,
} from "../../lib/scope-display.ts";
import type { useTranslation } from "../../lib/i18n.ts";

type Translate = ReturnType<typeof useTranslation>;

const localizedResources = new Set(resourceOrder);

interface ScopeSection {
  resource: string;
  /** Scopes in this section the user may toggle right now. */
  selectable: string[];
  groups: Array<PrefixGroup<ConsentScope>>;
}

function resourceTitle(resource: string, t: Translate): string {
  return localizedResources.has(resource)
    ? t(`oauth.consent.resources.${resource}`)
    : resource;
}

/**
 * Legacy scopes are localized here only for atproto, whose wording depends on
 * whether granular permissions follow it; others keep the server's text.
 */
function localizedScope(
  scope: ConsentScope,
  field: "name" | "description",
  granular: boolean,
  t: Translate,
): string {
  const fallback = field === "name" ? scope.display_name : scope.description;
  if (scope.display.resource !== "atproto") return fallback || scope.scope;
  const key = `oauth.consent.scopes.${granular ? "atprotoWithGranular" : "atproto"}.${field}`;
  const message = t(key);
  return message === key ? fallback : message;
}

function scopeRowLabel(
  scope: ConsentScope,
  granular: boolean,
  t: Translate,
): RowLabel {
  return scope.legacy
    ? { name: localizedScope(scope, "name", granular, t), literal: false }
    : {
        name: scope.display.name,
        prefix: scope.display.prefix,
        tag: scope.display.tag,
        literal: true,
      };
}

function buildScopeSections(
  scopes: readonly ConsentScope[],
  isSelectable: (scope: ConsentScope) => boolean,
  label: (scope: ConsentScope) => RowLabel,
): ScopeSection[] {
  return groupByResource(scopes, (scope) => scope.display.resource).map(
    ([resource, entries]) => ({
      resource,
      selectable: entries.filter(isSelectable).map((scope) => scope.scope),
      groups: groupByPrefix(
        entries.map((scope) => ({ item: scope, label: label(scope) })),
      ),
    }),
  );
}

function BreakableName({ name, literal }: { name: string; literal: boolean }) {
  if (!literal) return name;
  const parts = name.split(".");
  return parts.map((part, index) => (
    <Fragment key={parts.slice(0, index + 1).join(".")}>
      {index > 0 ? (
        <>
          .<wbr />
        </>
      ) : null}
      {part}
    </Fragment>
  ));
}

function Tag({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "accent";
}) {
  return (
    <span
      className={
        tone === "accent"
          ? "rounded bg-ctp-lavender/15 px-1.5 py-0.5 font-mono text-[0.6875rem] text-ctp-lavender"
          : "rounded bg-ctp-surface0 px-1.5 py-0.5 font-mono text-[0.6875rem] break-all text-ctp-subtext0"
      }
    >
      {children}
    </span>
  );
}

function ConsentRow({
  label,
  description,
  notes,
  required = false,
  checked,
  disabled,
  onToggle,
  children,
  t,
}: {
  label: RowLabel;
  description?: string;
  notes?: string[];
  required?: boolean;
  checked: boolean;
  disabled: boolean;
  onToggle: (selected: boolean) => void;
  children?: ReactNode;
  t: Translate;
}) {
  return (
    <div
      className={`rounded border border-ctp-surface0 bg-ctp-crust p-3 ${checked ? "" : "opacity-70"}`}
    >
      <label className="flex min-w-0 gap-3">
        <input
          type="checkbox"
          className="mt-1 size-4 shrink-0 accent-ctp-lavender"
          checked={checked}
          disabled={disabled}
          onChange={(event) => onToggle(event.target.checked)}
        />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span
              className={
                label.literal
                  ? "font-mono text-sm font-semibold break-words text-ctp-text"
                  : "text-sm font-semibold text-ctp-text"
              }
            >
              {label.prefix ? (
                <span className="sr-only">{label.prefix}.</span>
              ) : null}
              <BreakableName name={label.name} literal={label.literal} />
            </span>
            {label.tag ? <Tag>{label.tag}</Tag> : null}
            {required ? (
              <Tag tone="accent">{t("oauth.consent.required")}</Tag>
            ) : null}
          </span>
          {description ? (
            <span className="mt-1 block text-xs leading-5 text-ctp-subtext0">
              {description}
            </span>
          ) : null}
          {notes?.map((note) => (
            <span key={note} className="mt-2 block text-xs text-ctp-yellow">
              {note}
            </span>
          ))}
        </span>
      </label>
      {children ? <div className="mt-1 pl-7">{children}</div> : null}
    </div>
  );
}

function ScopeLineList({ lines }: { lines: readonly ScopeLine[] }) {
  return (
    <ul className="mt-2 grid gap-1">
      {lines.map((line) => (
        <li
          key={`${line.name}:${line.tag ?? ""}`}
          className="flex flex-wrap items-center gap-2 text-xs"
        >
          <code className="break-all text-ctp-subtext1">{line.name}</code>
          {line.tag ? <Tag>{line.tag}</Tag> : null}
        </li>
      ))}
    </ul>
  );
}

function SectionHeader({
  title,
  selected,
  total,
  disabled,
  onToggle,
}: {
  title: string;
  selected: number;
  total: number;
  disabled: boolean;
  onToggle: (selected: boolean) => void;
}) {
  const heading = (
    <span className="font-mono text-xs font-semibold tracking-wide text-ctp-overlay1 uppercase">
      {title}
    </span>
  );
  if (total === 0) return <h3>{heading}</h3>;
  return (
    <h3>
      <label className="flex items-center gap-3 px-3">
        <input
          type="checkbox"
          className="size-4 accent-ctp-lavender"
          checked={selected === total}
          ref={(input) => {
            if (input) input.indeterminate = selected > 0 && selected < total;
          }}
          disabled={disabled}
          onChange={() => onToggle(selected !== total)}
        />
        {heading}
        <span className="ml-auto font-mono text-xs text-ctp-overlay0">
          {selected}/{total}
        </span>
      </label>
    </h3>
  );
}

function UnavailableItem({
  name,
  literal = false,
  children,
}: {
  name: string;
  literal?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="text-sm">
      <strong className={literal ? "font-mono break-all" : undefined}>
        {name}
      </strong>
      <div className="mt-1 text-xs text-ctp-subtext0">{children}</div>
    </div>
  );
}

function UnavailableSubhead({ children }: { children: ReactNode }) {
  return (
    <p className="mt-2 text-xs font-semibold text-ctp-subtext1 first:mt-0">
      {children}
    </p>
  );
}

export function OAuthConsentView({
  consent,
  selections,
  remember,
  setRemember,
  loading,
  submitting,
  error,
  grantedScopes,
  approvableSets,
  restrictedScopes,
  limitedSets,
  failedSets,
  rejectedScopes,
  transitionSelected,
  anyDeselected,
  isSuperseded,
  setScopes,
  approve,
  deny,
  t,
}: {
  consent: ConsentData | null;
  selections: Record<string, boolean>;
  remember: boolean;
  setRemember: Dispatch<SetStateAction<boolean>>;
  loading: boolean;
  submitting: boolean;
  error: string | null;
  grantedScopes: ConsentScope[];
  approvableSets: ConsentPermissionSet[];
  restrictedScopes: ConsentScope[];
  limitedSets: ConsentPermissionSet[];
  failedSets: FailedPermissionSet[];
  rejectedScopes: RejectedScope[];
  transitionSelected: boolean;
  anyDeselected: boolean;
  isSuperseded: (item: { superseded?: boolean }) => boolean;
  setScopes: (scopes: readonly string[], selected: boolean) => void;
  approve: () => Promise<void>;
  deny: () => Promise<void>;
  t: Translate;
}) {
  const granular = consent ? hasGranularScopes(consent) : false;
  const toggleable = (item: { required?: boolean; superseded?: boolean }) =>
    !item.required && !isSuperseded(item);
  const sections = buildScopeSections(grantedScopes, toggleable, (scope) =>
    scopeRowLabel(scope, granular, t),
  );
  const toggleableSets = approvableSets
    .filter(toggleable)
    .map((permissionSet) => permissionSet.include_scope);
  const selectedCount = (scopes: readonly string[]) =>
    scopes.filter((scope) => selections[scope]).length;
  const supersededNotes = (item: { superseded?: boolean }) =>
    isSuperseded(item) ? [t("oauth.consent.supersededNote")] : [];
  const permissionSetName = (permissionSet: ConsentPermissionSet) =>
    permissionSet.title || permissionSet.nsid || permissionSet.include_scope;

  return (
    <AuthLayout
      title={consent?.client_name || t("oauth.consent.title")}
      description={
        consent
          ? t("oauth.consent.appWantsAccess", {
              app:
                consent.client_name ??
                consent.client_id ??
                t("oauth.consent.title"),
            })
          : undefined
      }
      wide
    >
      {loading || (submitting && consent?.show_consent === false) ? (
        <Loading label="Continuing authorization" />
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {consent?.show_consent ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(15rem,0.7fr)_minmax(0,1.3fr)]">
          <aside className="grid content-start gap-4">
            {consent.logo_uri ? (
              <img
                className="max-h-20 max-w-40 rounded object-contain"
                src={consent.logo_uri}
                alt=""
                referrerPolicy="no-referrer"
              />
            ) : null}
            {consent.client_uri ? (
              <a
                className="text-sm break-all"
                href={consent.client_uri}
                target="_blank"
                rel="noopener noreferrer"
              >
                {consent.client_uri}
              </a>
            ) : null}
            <Card className="grid gap-3 p-4 text-sm">
              {consent.is_delegation ? (
                <>
                  <p className="font-mono text-xs font-semibold text-ctp-mauve uppercase">
                    {t("oauthConsent.delegatedAccess")}
                  </p>
                  <p>
                    <span className="block text-xs text-ctp-overlay1">
                      {t("oauthConsent.actingAs")}
                    </span>
                    <span className="font-mono text-xs break-all">
                      {consent.did}
                    </span>
                  </p>
                  <p>
                    <span className="block text-xs text-ctp-overlay1">
                      {t("oauthConsent.controller")}
                    </span>
                    @{consent.controller_handle || consent.controller_did}
                  </p>
                  <p>
                    <span className="block text-xs text-ctp-overlay1">
                      {t("oauthConsent.accessLevel")}
                    </span>
                    {consent.delegation_level}
                  </p>
                </>
              ) : (
                <>
                  <span className="text-xs text-ctp-overlay1">
                    {t("oauth.consent.signingInAs")}
                  </span>
                  {consent.handle ? <strong>@{consent.handle}</strong> : null}
                  <span className="font-mono text-xs break-all text-ctp-overlay1">
                    {consent.did}
                  </span>
                </>
              )}
            </Card>
            {consent.is_delegation &&
            consent.delegation_level &&
            consent.delegation_level !== "Owner" ? (
              <Alert tone="warning">
                <strong>{t("oauthConsent.permissionsLimited")}</strong>
                <p className="mt-1">
                  {consent.delegation_level === "Viewer"
                    ? t("oauthConsent.viewerLimitedDesc")
                    : consent.delegation_level === "Editor"
                      ? t("oauthConsent.editorLimitedDesc")
                      : t("oauthConsent.permissionsLimitedDesc", {
                          level: consent.delegation_level,
                        })}
                </p>
              </Alert>
            ) : null}
            {transitionSelected ? (
              <Alert tone="warning">
                <strong>{t("oauth.consent.supersedeWarningTitle")}</strong>
                <p className="mt-1">
                  {t(
                    consent.transition_supersedes
                      ? "oauth.consent.supersedeWarningBodyMixed"
                      : "oauth.consent.supersedeWarningBody",
                  )}
                </p>
              </Alert>
            ) : null}
            {anyDeselected ? (
              <Alert tone="warning">
                <strong>{t("oauth.consent.deselectedWarningTitle")}</strong>
                <p className="mt-1">
                  {t("oauth.consent.deselectedWarningBody")}
                </p>
              </Alert>
            ) : null}
          </aside>
          <div className="grid gap-5">
            <h2 className="font-mono text-lg font-semibold text-ctp-text">
              {t("oauth.consent.permissionsRequested")}
            </h2>
            {consent.scopes.length === 0 && approvableSets.length === 0 ? (
              <Alert>
                <strong>{t("oauthConsent.readOnlyAccess")}</strong>
                <p className="mt-1">{t("oauthConsent.readOnlyDesc")}</p>
              </Alert>
            ) : null}
            {sections.map((section) => (
              <section key={section.resource} className="grid gap-2">
                <SectionHeader
                  title={resourceTitle(section.resource, t)}
                  selected={selectedCount(section.selectable)}
                  total={section.selectable.length}
                  disabled={submitting}
                  onToggle={(selected) =>
                    setScopes(section.selectable, selected)
                  }
                />
                {section.groups.map((group) => (
                  <div key={group.prefix ?? ""} className="grid gap-2">
                    {group.prefix ? (
                      <p className="flex items-center gap-2 px-3 font-mono text-xs break-all text-ctp-subtext0">
                        {group.prefix}
                        <span className="rounded bg-ctp-surface0 px-1.5 text-ctp-overlay1">
                          {group.rows.length}
                        </span>
                      </p>
                    ) : null}
                    <div
                      className={
                        group.prefix
                          ? "grid gap-2 sm:grid-cols-2"
                          : "grid gap-2"
                      }
                    >
                      {group.rows.map(({ item: scope, label }) => (
                        <ConsentRow
                          key={scope.scope}
                          label={label}
                          description={
                            label.literal
                              ? undefined
                              : localizedScope(
                                  scope,
                                  "description",
                                  granular,
                                  t,
                                )
                          }
                          notes={supersededNotes(scope)}
                          required={scope.required}
                          checked={
                            isSuperseded(scope) ||
                            selections[scope.scope] === true
                          }
                          disabled={
                            scope.required || isSuperseded(scope) || submitting
                          }
                          onToggle={(selected) =>
                            setScopes([scope.scope], selected)
                          }
                          t={t}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            ))}
            {approvableSets.length > 0 ? (
              <section className="grid gap-2">
                <SectionHeader
                  title={t("oauth.consent.permissionSets")}
                  selected={selectedCount(toggleableSets)}
                  total={toggleableSets.length}
                  disabled={submitting}
                  onToggle={(selected) => setScopes(toggleableSets, selected)}
                />
                {approvableSets.map((permissionSet) => {
                  const allowedLines = scopeLines(
                    permissionSet.expanded.filter((scope) => !scope.restricted),
                  );
                  return (
                    <ConsentRow
                      key={permissionSet.include_scope}
                      label={{
                        name: permissionSetName(permissionSet),
                        tag: permissionSet.aud,
                        literal: !permissionSet.title,
                      }}
                      description={permissionSet.detail}
                      notes={[
                        ...(permissionSet.expanded.some(
                          (scope) => scope.restricted,
                        )
                          ? [t("oauth.consent.setPartiallyLimited")]
                          : []),
                        ...supersededNotes(permissionSet),
                      ]}
                      checked={
                        isSuperseded(permissionSet) ||
                        selections[permissionSet.include_scope] === true
                      }
                      disabled={isSuperseded(permissionSet) || submitting}
                      onToggle={(selected) =>
                        setScopes([permissionSet.include_scope], selected)
                      }
                      t={t}
                    >
                      <details className="text-xs text-ctp-subtext0">
                        <summary className="cursor-pointer text-ctp-blue">
                          {t("oauth.consent.showIncludedScopes", {
                            count: allowedLines.length,
                          })}
                        </summary>
                        <ScopeLineList lines={allowedLines} />
                      </details>
                    </ConsentRow>
                  );
                })}
              </section>
            ) : null}
            {restrictedScopes.length > 0 ||
            limitedSets.length > 0 ||
            failedSets.length > 0 ||
            rejectedScopes.length > 0 ? (
              <section className="grid gap-2 rounded border border-ctp-yellow/40 p-4">
                <h3 className="font-mono text-xs font-semibold tracking-wide text-ctp-yellow uppercase">
                  {t("oauth.consent.unavailablePermissions")}
                </h3>
                {restrictedScopes.length > 0 || limitedSets.length > 0 ? (
                  <UnavailableSubhead>
                    {t("oauth.consent.unavailableLimited")}
                  </UnavailableSubhead>
                ) : null}
                {restrictedScopes.map((scope) => (
                  <UnavailableItem
                    key={scope.scope}
                    name={localizedScope(scope, "name", granular, t)}
                  >
                    <ScopeLineList lines={scope.display.lines} />
                  </UnavailableItem>
                ))}
                {limitedSets.map((permissionSet) => (
                  <UnavailableItem
                    key={permissionSet.include_scope}
                    name={permissionSetName(permissionSet)}
                  >
                    <ScopeLineList
                      lines={scopeLines(
                        permissionSet.expanded.filter(
                          (scope) => scope.restricted,
                        ),
                      )}
                    />
                  </UnavailableItem>
                ))}
                {failedSets.length > 0 ? (
                  <UnavailableSubhead>
                    {t("oauth.consent.unavailableFailed")}
                  </UnavailableSubhead>
                ) : null}
                {failedSets.map((failed) => (
                  <UnavailableItem
                    key={`${failed.aud ?? ""}:${failed.nsid}`}
                    name={`${failed.nsid}${failed.aud ? ` (${failed.aud})` : ""}`}
                    literal
                  >
                    {t(unavailableReasonKey("setFailureReason", failed.reason))}
                  </UnavailableItem>
                ))}
                {rejectedScopes.length > 0 ? (
                  <UnavailableSubhead>
                    {t("oauth.consent.unavailableRejected")}
                  </UnavailableSubhead>
                ) : null}
                {rejectedScopes.map((rejected) => (
                  <UnavailableItem
                    key={`${rejected.reason}:${rejected.scope}`}
                    name={rejected.scope}
                    literal
                  >
                    {t(
                      unavailableReasonKey(
                        "scopeRejectionReason",
                        rejected.reason,
                      ),
                    )}
                  </UnavailableItem>
                ))}
              </section>
            ) : null}
            <label className="flex items-center gap-2 text-sm text-ctp-subtext0">
              <input
                type="checkbox"
                checked={remember}
                onChange={(event) => setRemember(event.target.checked)}
                className="accent-ctp-lavender"
              />{" "}
              {t("oauth.consent.rememberChoiceLabel")}
            </label>
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                onClick={() => void deny()}
                disabled={submitting}
              >
                {t("oauth.consent.deny")}
              </Button>
              <Button onClick={() => void approve()} disabled={submitting}>
                {submitting
                  ? t("oauth.consent.authorizing")
                  : t("oauth.consent.authorize")}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </AuthLayout>
  );
}
