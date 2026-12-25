const byteUnits = [
  { unit: "gigabyte", size: 1_000_000_000 },
  { unit: "megabyte", size: 1_000_000 },
  { unit: "kilobyte", size: 1_000 },
] as const;

export function formatByteSize(bytes: number, locale?: string): string {
  const match = byteUnits.find(({ size }) => bytes >= size);
  if (!match) return `${new Intl.NumberFormat(locale).format(bytes)} B`;
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: match.unit,
    unitDisplay: "short",
    maximumFractionDigits: 1,
  }).format(bytes / match.size);
}
