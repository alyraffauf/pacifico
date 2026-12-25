import { describe, expect, it } from "vitest";
import { formatByteSize } from "./format-bytes.ts";

describe("formatByteSize", () => {
  it.each([
    [512, "512 B"],
    [5_000_000, "5 MB"],
    [52_428_800, "52.4 MB"],
    [2_000_000_000, "2 GB"],
  ])("formats %d bytes", (bytes, expected) => {
    expect(formatByteSize(bytes, "en")).toBe(expected);
  });
});
