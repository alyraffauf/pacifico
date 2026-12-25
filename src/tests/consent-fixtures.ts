import type {
  ConsentPermissionSet,
  ConsentScope,
  ScopeDisplay,
} from "../lib/pacifico/consent.ts";

/** A consent scope shaped the way Tranquil's consent endpoint returns it. */
export function consentScope(
  scope: string,
  display: Partial<ScopeDisplay> & Pick<ScopeDisplay, "resource" | "name">,
  overrides: Partial<ConsentScope> = {},
): ConsentScope {
  return {
    scope,
    legacy: false,
    display: {
      lines: [{ name: scope.split("?")[0] ?? scope, tag: display.tag }],
      ...display,
    },
    required: false,
    description: `Access to ${scope}`,
    display_name: scope,
    granted: null,
    restricted: false,
    superseded: false,
    ...overrides,
  };
}

export const atprotoScope = consentScope(
  "atproto",
  { resource: "atproto", name: "atproto" },
  {
    legacy: true,
    required: true,
    display_name: "Server name for atproto",
    description: "Server description for atproto",
  },
);

export const transitionGenericScope = consentScope(
  "transition:generic",
  {
    resource: "transition",
    name: "generic",
    lines: [{ name: "transition:generic" }],
  },
  {
    legacy: true,
    display_name: "Full account access",
    description: "Read and write everything in your account",
  },
);

export function permissionSet(
  nsid: string,
  expanded: ConsentScope[],
  overrides: Partial<ConsentPermissionSet> = {},
): ConsentPermissionSet {
  return {
    nsid,
    include_scope: `include:${nsid}`,
    expanded,
    granted: null,
    restricted: false,
    superseded: false,
    ...overrides,
  };
}
