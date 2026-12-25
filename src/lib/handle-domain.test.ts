import { describe, expect, it } from "vitest";
import { joinHandle, normalizeUserDomain } from "./handle-domain.ts";

describe("handle domains", () => {
  it("strips the spec's leading dot from a user domain", () => {
    expect(normalizeUserDomain(".example.com")).toBe("example.com");
    expect(normalizeUserDomain("example.com")).toBe("example.com");
  });

  it("joins a name and domain with exactly one dot", () => {
    expect(joinHandle(" alice ", ".example.com")).toBe("alice.example.com");
    expect(joinHandle("alice", "example.com")).toBe("alice.example.com");
    expect(joinHandle("alice", "")).toBe("alice");
  });
});
