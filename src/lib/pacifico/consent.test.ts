import { describe, expect, it } from "vitest";
import {
  approvedConsentScopes,
  hasGranularScopes,
  initialConsentSelections,
  scopeLines,
  unavailableReasonKey,
  updateConsentSelection,
  updateConsentSelections,
  type ConsentData,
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
  scopes: [atprotoScope, transitionGenericScope, postScope, emailScope],
  permission_sets: [examplePermissions, limitedPermissions],
};

describe("OAuth consent selections", () => {
  it("selects required and previously granted scopes, and omits restricted ones", () => {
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

  it("leaves superseded scopes alone when the server says nothing is superseded", () => {
    const selections = updateConsentSelection(
      { ...consent, transition_supersedes: false },
      initialConsentSelections(consent),
      "transition:generic",
      true,
    );

    expect(selections["repo:app.bsky.feed.post"]).toBe(false);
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
      { ...consent, transition_supersedes: false },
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
