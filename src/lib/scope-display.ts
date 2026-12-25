const resourceOrder = [
  "atproto",
  "transition",
  "account",
  "identity",
  "repo",
  "blob",
  "rpc",
  "space",
];

export function groupBy<Item, Key>(
  items: readonly Item[],
  keyOf: (item: Item) => Key,
): Map<Key, Item[]> {
  const groups = new Map<Key, Item[]>();
  for (const item of items) {
    const key = keyOf(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return groups;
}

function resourceRank(resource: string): number {
  const index = resourceOrder.indexOf(resource);
  return index === -1 ? resourceOrder.length : index;
}

/** Groups items by scope resource, in the order a consent screen lists them. */
export function groupByResource<Item>(
  items: readonly Item[],
  resourceOf: (item: Item) => string,
): Array<[string, Item[]]> {
  return [...groupBy(items, resourceOf)].sort(
    ([left], [right]) => resourceRank(left) - resourceRank(right),
  );
}

export interface RowLabel {
  prefix?: string;
  name: string;
  tag?: string;
  /** A literal label is an identifier such as an NSID, not prose. */
  literal: boolean;
}

export interface LabeledRow<Item> {
  item: Item;
  label: RowLabel;
}

export interface PrefixGroup<Item> {
  prefix?: string;
  rows: Array<LabeledRow<Item>>;
}

function domainOf({ prefix }: RowLabel): string | undefined {
  return prefix?.split(".").slice(0, 2).join(".");
}

function fullName({ prefix, name }: RowLabel): string {
  return prefix ? `${prefix}.${name}` : name;
}

function sharedPrefix(prefixes: readonly string[]): string {
  const [first = [], ...rest] = prefixes.map((prefix) => prefix.split("."));
  const diverges = first.findIndex((segment, index) =>
    rest.some((other) => other[index] !== segment),
  );
  return first.slice(0, diverges === -1 ? first.length : diverges).join(".");
}

function prefixGroup<Item>(
  rows: Array<LabeledRow<Item>>,
  grouped: boolean,
): PrefixGroup<Item> {
  const prefix = grouped
    ? sharedPrefix(rows.map(({ label }) => label.prefix ?? ""))
    : undefined;
  return {
    prefix,
    rows: rows.map(({ item, label }) => ({
      item,
      label: {
        ...label,
        prefix,
        name: prefix
          ? fullName(label).slice(prefix.length + 1)
          : fullName(label),
      },
    })),
  };
}

/**
 * Groups rows whose NSID prefixes share an authority (such as `org.tangled`)
 * under their longest common prefix. Rows with no prefix, or that are alone in
 * their authority, are listed ungrouped under their full name.
 */
export function groupByPrefix<Item>(
  rows: ReadonlyArray<LabeledRow<Item>>,
): Array<PrefixGroup<Item>> {
  const byDomain = groupBy(rows, ({ label }) => domainOf(label));
  const keyOf = ({ label }: LabeledRow<Item>): string | undefined => {
    const domain = domainOf(label);
    return domain !== undefined && (byDomain.get(domain)?.length ?? 0) > 1
      ? domain
      : undefined;
  };
  return [...groupBy(rows, keyOf)]
    .map(([key, members]) => prefixGroup(members, key !== undefined))
    .sort((left, right) =>
      (left.prefix ?? "").localeCompare(right.prefix ?? ""),
    );
}
