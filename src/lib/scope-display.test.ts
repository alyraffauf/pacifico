import { describe, expect, it } from "vitest";
import {
  groupByPrefix,
  groupByResource,
  type LabeledRow,
} from "./scope-display.ts";

function row(name: string, prefix?: string): LabeledRow<string> {
  return {
    item: prefix ? `${prefix}.${name}` : name,
    label: { name, prefix, literal: true },
  };
}

function summarize(groups: ReturnType<typeof groupByPrefix<string>>) {
  return groups.map(({ prefix, rows }) => [
    prefix,
    rows.map(({ label }) => label.name),
  ]);
}

describe("groupByResource", () => {
  it("orders sections by resource and puts unknown resources last", () => {
    const items = [
      { resource: "include" },
      { resource: "space" },
      { resource: "repo" },
      { resource: "atproto" },
      { resource: "rpc" },
      { resource: "atproto" },
      { resource: "transition" },
    ];

    const sections = groupByResource(items, (item) => item.resource);

    expect(sections.map(([resource]) => resource)).toEqual([
      "atproto",
      "transition",
      "repo",
      "rpc",
      "space",
      "include",
    ]);
    expect(sections[0]?.[1]).toHaveLength(2);
  });
});

describe("groupByPrefix", () => {
  it("groups rows that share an NSID authority under their common prefix", () => {
    const groups = groupByPrefix([
      row("star", "org.tangled.feed"),
      row("pull", "org.tangled.repo"),
      row("other", "dev.jola.bla"),
    ]);

    expect(summarize(groups)).toEqual([
      [undefined, ["dev.jola.bla.other"]],
      ["org.tangled", ["feed.star", "repo.pull"]],
    ]);
  });

  it("uses the longest shared prefix, not just the authority", () => {
    const groups = groupByPrefix([
      row("post", "app.bsky.feed"),
      row("like", "app.bsky.feed"),
    ]);

    expect(summarize(groups)).toEqual([["app.bsky.feed", ["post", "like"]]]);
  });

  it("keeps rows without a prefix ungrouped under their own name", () => {
    const groups = groupByPrefix([
      { item: "atproto", label: { name: "AT Protocol", literal: false } },
      row("email"),
      row("app.bsky.feed.like, app.bsky.feed.post"),
    ]);

    expect(summarize(groups)).toEqual([
      [
        undefined,
        ["AT Protocol", "email", "app.bsky.feed.like, app.bsky.feed.post"],
      ],
    ]);
  });

  it("keeps each row's item and tag", () => {
    const [group] = groupByPrefix([
      {
        item: "rpc:org.tangled.repo.create?aud=*",
        label: {
          name: "create",
          prefix: "org.tangled.repo",
          tag: "aud=*",
          literal: true,
        },
      },
      row("star", "org.tangled.feed"),
    ]);

    expect(group?.rows[0]).toEqual({
      item: "rpc:org.tangled.repo.create?aud=*",
      label: {
        name: "repo.create",
        prefix: "org.tangled",
        tag: "aud=*",
        literal: true,
      },
    });
  });
});
