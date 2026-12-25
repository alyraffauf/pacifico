import { afterEach, describe, expect, it, vi } from "vitest";
import { api, castSession } from "./api.ts";
import {
  getAuthState,
  initAuth,
  resetAuthForTest,
  setSession,
  subscribeToAuthState,
} from "./auth.ts";
import { setLocale, translate } from "./i18n.ts";

const ACCOUNTS_KEY = "tranquil_pds_accounts";
const SESSION_KEY = "tranquil_pds_session";

const alice = {
  did: "did:plc:alice",
  handle: "alice.test",
  accessJwt: "alice-access",
  refreshJwt: "alice-refresh",
};

describe("auth", () => {
  afterEach(async () => {
    resetAuthForTest();
    await setLocale("en");
  });

  it("keeps saved accounts when a standalone page signs in before restore", () => {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify([alice]));

    setSession({
      did: "did:plc:bob",
      handle: "bob.test",
      accessJwt: "bob-access",
      refreshJwt: "bob-refresh",
    });

    const saved = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) ?? "[]") as {
      did: string;
    }[];
    expect(saved.map((account) => account.did)).toEqual([
      "did:plc:alice",
      "did:plc:bob",
    ]);
    expect(getAuthState().savedAccounts).toHaveLength(2);
  });

  it("applies the session locale before reporting the user as signed in", async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(alice));
    vi.spyOn(api, "getSession").mockResolvedValue(
      castSession({ ...alice, preferredLocale: "fr" }),
    );
    const cancelLabelWhenAuthenticated: string[] = [];
    const unsubscribe = subscribeToAuthState(() => {
      if (getAuthState().kind === "authenticated") {
        cancelLabelWhenAuthenticated.push(translate("common.cancel"));
      }
    });

    await initAuth();
    unsubscribe();

    expect(cancelLabelWhenAuthenticated).toEqual(["Annuler"]);
  });

  it("keeps a standalone sign-in instead of fetching the session again", async () => {
    setSession(alice);
    const getSession = vi.spyOn(api, "getSession");
    const kinds: string[] = [];
    const unsubscribe = subscribeToAuthState(() => {
      kinds.push(getAuthState().kind);
    });

    await initAuth();
    unsubscribe();

    expect(getSession).not.toHaveBeenCalled();
    expect(kinds).toEqual([]);
    expect(getAuthState().kind).toBe("authenticated");
  });
});
