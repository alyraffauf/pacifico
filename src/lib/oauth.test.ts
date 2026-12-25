import { describe, expect, it } from "vitest";
import metadata from "../../public/oauth-client-metadata.json";
import { SCOPES } from "./oauth.ts";

describe("OAuth client metadata", () => {
  it("advertises every scope the app requests", () => {
    const advertised = new Set(metadata.scope.split(" "));
    const uncovered = SCOPES.split(" ").filter(
      (scope) =>
        !advertised.has(scope) && !advertised.has(`${scope.split(":")[0]}:*`),
    );
    expect(uncovered).toEqual([]);
  });
});
