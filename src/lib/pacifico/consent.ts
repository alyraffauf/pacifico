/** One raw scope line, as a permission set breakdown lists it. */
export interface ScopeLine {
  name: string;
  tag?: string;
}

/** How Tranquil asks a scope to be labeled on the consent screen. */
export interface ScopeDisplay {
  resource: string;
  name: string;
  prefix?: string;
  tag?: string;
  lines: ScopeLine[];
}

export interface ConsentScope {
  scope: string;
  /** Legacy scopes (atproto, transition:*) carry prose names and descriptions. */
  legacy: boolean;
  display: ScopeDisplay;
  required: boolean;
  description: string;
  display_name: string;
  granted: boolean | null;
  restricted?: boolean;
  superseded?: boolean;
  effective_scope?: string;
}

export interface ConsentPermissionSet {
  nsid: string;
  aud?: string;
  include_scope: string;
  title?: string;
  detail?: string;
  expanded: ConsentScope[];
  granted: boolean | null;
  restricted?: boolean;
  superseded?: boolean;
}

export interface FailedPermissionSet {
  nsid: string;
  aud?: string;
  reason: string;
}

export interface RejectedScope {
  /** The scope exactly as the client requested it; it may be malformed. */
  scope: string;
  reason: string;
}

export interface ConsentData {
  request_uri: string;
  client_id?: string;
  client_name: string | null;
  client_uri: string | null;
  logo_uri?: string | null;
  scopes: ConsentScope[];
  permission_sets?: ConsentPermissionSet[];
  failed_sets?: FailedPermissionSet[];
  rejected_scopes?: RejectedScope[];
  transition_supersedes?: boolean;
  show_consent: boolean;
  did?: string;
  handle?: string;
  is_delegation?: boolean;
  controller_did?: string;
  controller_handle?: string;
  delegation_level?: string;
}

export const transitionScope = "transition:generic";

/**
 * Fills in `legacy` and `display` for scopes from a Tranquil release that
 * predates them, so those scopes render as prose under their own resource
 * instead of breaking the consent screen.
 */
export function normalizeConsentData(consent: ConsentData): ConsentData {
  const normalize = (scope: ConsentScope): ConsentScope =>
    scope.display
      ? scope
      : {
          ...scope,
          legacy: true,
          display: {
            resource: scope.scope.split(/[:?]/)[0] ?? scope.scope,
            name: scope.scope,
            lines: [{ name: scope.effective_scope ?? scope.scope }],
          },
        };
  return {
    ...consent,
    scopes: consent.scopes.map(normalize),
    permission_sets: consent.permission_sets?.map((permissionSet) => ({
      ...permissionSet,
      expanded: (permissionSet.expanded ?? []).map(normalize),
    })),
  };
}

export function initialConsentSelections(
  consent: ConsentData,
): Record<string, boolean> {
  const selections: Record<string, boolean> = Object.fromEntries([
    ...consent.scopes
      .filter((scope) => !scope.restricted)
      .map(
        (scope) =>
          [scope.scope, scope.required || scope.granted !== false] as const,
      ),
    ...(consent.permission_sets ?? [])
      .filter((permissionSet) => !permissionSet.restricted)
      .map(
        (permissionSet) =>
          [
            permissionSet.include_scope,
            permissionSet.granted !== false,
          ] as const,
      ),
  ]);
  // Superseded scopes show as granted while generic access is selected, so
  // they must be approved too.
  return selections[transitionScope]
    ? updateConsentSelections(consent, selections, [transitionScope], true)
    : selections;
}

export function updateConsentSelection(
  consent: ConsentData,
  current: Record<string, boolean>,
  scope: string,
  selected: boolean,
): Record<string, boolean> {
  return updateConsentSelections(consent, current, [scope], selected);
}

/**
 * Sets several scopes at once. Selecting `transition:generic` also selects
 * every scope and permission set it supersedes.
 */
export function updateConsentSelections(
  consent: ConsentData,
  current: Record<string, boolean>,
  scopes: readonly string[],
  selected: boolean,
): Record<string, boolean> {
  const next = { ...current };
  for (const scope of scopes) next[scope] = selected;
  if (!selected || !scopes.includes(transitionScope)) return next;

  for (const scope of consent.scopes) {
    if (scope.superseded && !scope.restricted) next[scope.scope] = true;
  }
  for (const permissionSet of consent.permission_sets ?? []) {
    if (permissionSet.superseded && !permissionSet.restricted)
      next[permissionSet.include_scope] = true;
  }
  return next;
}

export function approvedConsentScopes(
  consent: ConsentData,
  selections: Record<string, boolean>,
): string[] {
  const approvedScopes = Object.keys(selections).filter(
    (scope) => selections[scope],
  );
  if (
    approvedScopes.length === 0 &&
    consent.scopes.length === 0 &&
    (consent.permission_sets?.length ?? 0) === 0
  ) {
    return ["atproto"];
  }
  return approvedScopes;
}

/**
 * The distinct raw scope lines a list of scopes grants, for a compact
 * breakdown.
 */
export function scopeLines(scopes: readonly ConsentScope[]): ScopeLine[] {
  const lines = new Map<string, ScopeLine>();
  for (const line of scopes.flatMap((scope) => scope.display.lines))
    lines.set(`${line.name}\u0000${line.tag ?? ""}`, line);
  return [...lines.values()];
}

const granularResources = new Set([
  "repo",
  "blob",
  "rpc",
  "account",
  "identity",
  "space",
]);

/** Whether the request names permissions beyond the legacy atproto scopes. */
export function hasGranularScopes(consent: ConsentData): boolean {
  return (
    consent.scopes.some((scope) =>
      granularResources.has(scope.display.resource),
    ) || (consent.permission_sets?.length ?? 0) > 0
  );
}

const knownReasons = {
  setFailureReason: [
    "unreachable",
    "not_found",
    "malformed",
    "not_a_permission_set",
    "malformed_lexicon",
    "empty_permissions",
  ],
  scopeRejectionReason: ["unrecognized", "not_registered"],
} as const satisfies Record<string, readonly string[]>;

/** The locale key explaining why a permission set or scope is unavailable. */
export function unavailableReasonKey(
  group: keyof typeof knownReasons,
  reason: string,
): string {
  const known: readonly string[] = knownReasons[group];
  return `oauth.consent.${group}.${known.includes(reason) ? reason : "unknown"}`;
}
