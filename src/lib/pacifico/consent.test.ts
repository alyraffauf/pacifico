import { describe, expect, it } from "vitest";
import {
  approvedConsentScopes,
  hasGranularScopes,
  initialConsentSelections,
  normalizeConsentData,
  scopeLines,
  unavailableReasonKey,
  updateConsentSelection,
  updateConsentSelections,
  type ConsentData,
  type ConsentPermissionSet,
  type ConsentScope,
} from "./consent.ts";
import {
  atprotoScope,
  consentScope,
  permissionSet,
  transitionGenericScope,
} from "../../tests/consent-fixtures.ts";

const postScope = consentScope(
  "repo:app.bsky.feed.post",
  { resource: "repo", prefix: "app.bsky.feed", name: "post" },
  { granted: false, superseded: true },
);
const emailScope = consentScope(
  "account:email",
  { resource: "account", name: "email", tag: "read" },
  { restricted: true, superseded: true },
);
const examplePermissions = permissionSet("example.permissions", [], {
  granted: false,
  superseded: true,
});
const limitedPermissions = permissionSet("example.limited", [], {
  restricted: true,
  superseded: true,
});

const consent: ConsentData = {
  request_uri: "urn:request:test",
  client_name: "Test client",
  client_uri: null,
  show_consent: true,
  transition_supersedes: true,
  scopes: [
    atprotoScope,
    { ...transitionGenericScope, granted: false },
    postScope,
    emailScope,
  ],
  permission_sets: [examplePermissions, limitedPermissions],
};

describe("OAuth consent selections", () => {
  it("selects required scopes and everything generic access supersedes, and omits restricted ones", () => {
    const selections = initialConsentSelections({
      ...consent,
      scopes: [
        { ...atprotoScope, granted: false },
        transitionGenericScope,
        postScope,
        emailScope,
      ],
    });

    expect(selections).toEqual({
      atproto: true,
      "transition:generic": true,
      "repo:app.bsky.feed.post": true,
      "include:example.permissions": true,
    });
  });

  it("leaves previously declined scopes alone when generic access starts deselected", () => {
    expect(initialConsentSelections(consent)).toEqual({
      atproto: true,
      "transition:generic": false,
      "repo:app.bsky.feed.post": false,
      "include:example.permissions": false,
    });
  });

  it("selects superseded scopes and sets when generic transition access is enabled", () => {
    const selections = updateConsentSelection(
      consent,
      initialConsentSelections(consent),
      "transition:generic",
      true,
    );

    expect(selections["repo:app.bsky.feed.post"]).toBe(true);
    expect(selections["include:example.permissions"]).toBe(true);
    expect(selections["account:email"]).toBeUndefined();
    expect(selections["include:example.limited"]).toBeUndefined();
  });

  it("only cascades when generic transition access is selected, not deselected", () => {
    const selections = updateConsentSelections(
      consent,
      initialConsentSelections(consent),
      ["transition:generic", "repo:app.bsky.feed.post"],
      false,
    );

    expect(selections["transition:generic"]).toBe(false);
    expect(selections["repo:app.bsky.feed.post"]).toBe(false);
    expect(selections["include:example.permissions"]).toBe(false);
  });

  it("sets every scope in a section at once", () => {
    const selections = updateConsentSelections(
      consent,
      {},
      ["repo:a", "repo:b"],
      true,
    );

    expect(selections).toEqual({ "repo:a": true, "repo:b": true });
  });

  it("approves only the selected scopes", () => {
    expect(
      approvedConsentScopes(consent, {
        atproto: true,
        "transition:generic": false,
        "repo:app.bsky.feed.post": true,
      }),
    ).toEqual(["atproto", "repo:app.bsky.feed.post"]);
  });

  it("uses the AT Protocol fallback for an empty consent request", () => {
    expect(
      approvedConsentScopes(
        { ...consent, scopes: [], permission_sets: [] },
        {},
      ),
    ).toEqual(["atproto"]);
  });
});

describe("OAuth consent display helpers", () => {
  it("gives scopes from an older Tranquil a prose display under their resource", () => {
    const olderScope = {
      scope: "repo:app.bsky.feed.post",
      category: "Repository",
      required: false,
      description: "Posts",
      display_name: "Posts",
      granted: null,
    } as unknown as ConsentScope;
    const olderSet = {
      nsid: "example.permissions",
      include_scope: "include:example.permissions",
      granted: null,
    } as unknown as ConsentPermissionSet;

    const normalized = normalizeConsentData({
      ...consent,
      scopes: [olderScope],
      permission_sets: [olderSet],
    });

    expect(normalized.scopes[0]).toMatchObject({
      legacy: true,
      display: {
        resource: "repo",
        name: "repo:app.bsky.feed.post",
        lines: [{ name: "repo:app.bsky.feed.post" }],
      },
    });
    expect(normalized.permission_sets?.[0]?.expanded).toEqual([]);

    const narrowed = normalizeConsentData({
      ...consent,
      scopes: [
        {
          ...olderScope,
          scope: "repo:app.bsky.feed.post?action=create&action=delete",
          effective_scope: "repo:app.bsky.feed.post?action=create",
        },
      ],
    });
    expect(narrowed.scopes[0]?.display.lines).toEqual([
      { name: "repo:app.bsky.feed.post?action=create" },
    ]);
  });

  it("lists each line of a multi-collection scope once", () => {
    const multiCollection = consentScope(
      "repo?collection=app.bsky.feed.like&collection=app.bsky.feed.post&action=create",
      {
        resource: "repo",
        name: "app.bsky.feed.like, app.bsky.feed.post",
        tag: "create",
        lines: [
          { name: "repo:app.bsky.feed.like", tag: "create" },
          { name: "repo:app.bsky.feed.post", tag: "create" },
        ],
      },
    );
    const duplicateLike = consentScope(
      "repo:app.bsky.feed.like?action=create",
      {
        resource: "repo",
        name: "like",
        tag: "create",
        lines: [{ name: "repo:app.bsky.feed.like", tag: "create" }],
      },
    );

    expect(scopeLines([multiCollection, duplicateLike])).toEqual([
      { name: "repo:app.bsky.feed.like", tag: "create" },
      { name: "repo:app.bsky.feed.post", tag: "create" },
    ]);
  });

  it("treats granular resources and permission sets as granular", () => {
    const legacyOnly = {
      ...consent,
      scopes: [atprotoScope, transitionGenericScope],
      permission_sets: [],
    };

    expect(hasGranularScopes(legacyOnly)).toBe(false);
    expect(hasGranularScopes({ ...legacyOnly, scopes: [postScope] })).toBe(
      true,
    );
    expect(
      hasGranularScopes({
        ...legacyOnly,
        scopes: [
          consentScope("space:com.example.forum", {
            resource: "space",
            name: "forum",
          }),
        ],
      }),
    ).toBe(true);
    expect(
      hasGranularScopes({
        ...legacyOnly,
        permission_sets: [examplePermissions],
      }),
    ).toBe(true);
  });

  it("falls back to a generic reason for reasons it does not know", () => {
    expect(unavailableReasonKey("scopeRejectionReason", "not_registered")).toBe(
      "oauth.consent.scopeRejectionReason.not_registered",
    );
    expect(unavailableReasonKey("scopeRejectionReason", "not_found")).toBe(
      "oauth.consent.scopeRejectionReason.unknown",
    );
    expect(unavailableReasonKey("setFailureReason", "not_found")).toBe(
      "oauth.consent.setFailureReason.not_found",
    );
  });
});
