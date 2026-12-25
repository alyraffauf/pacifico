import { describe, expect, it } from "vitest";
import {
  READ_ONLY_ENDPOINTS,
  READ_ONLY_SCOPES,
} from "./read-only-endpoints.ts";

describe("READ_ONLY_SCOPES", () => {
  it("is one rpc scope over the read-only endpoints plus account status", () => {
    const [atproto, rpc, account, ...rest] = READ_ONLY_SCOPES.split(" ");
    expect(atproto).toBe("atproto");
    expect(account).toBe("account:status");
    expect(rest).toEqual([]);
    expect(rpc).toMatch(/^rpc\?lxm=/);

    const params = new URLSearchParams(rpc.replace(/^rpc\?/, ""));
    expect(params.getAll("aud")).toEqual(["*"]);
    expect(new Set(params.getAll("lxm"))).toEqual(new Set(READ_ONLY_ENDPOINTS));
  });

  // Tranquil PDS keeps rpc lxm values in a sorted set and lists app password
  // scopes in that canonical form. The preset only matches its listed form if
  // the lxm values are already sorted and unique.
  it("lists lxm values in Tranquil's canonical order", () => {
    const lxms = new URLSearchParams(
      READ_ONLY_SCOPES.split(" ")[1].replace(/^rpc\?/, ""),
    ).getAll("lxm");
    const canonical = [...new Set(lxms)].sort();
    expect(lxms).toEqual(canonical);
  });

  // Tranquil PDS 0.9 rejects NSID wildcards such as app.bsky.* in app password scopes.
  it("names every endpoint without wildcards", () => {
    expect(READ_ONLY_SCOPES).not.toContain(".*");
    for (const endpoint of READ_ONLY_ENDPOINTS) {
      expect(endpoint).not.toContain("*");
    }
  });
});
