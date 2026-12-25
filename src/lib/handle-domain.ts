// ATProto describeServer advertises user domains with a leading dot
// (".example.com"). The UI shows and joins bare domains.
export function normalizeUserDomain(domain: string): string {
  return domain.replace(/^\.+/, "");
}

export function joinHandle(name: string, domain: string): string {
  const suffix = normalizeUserDomain(domain);
  return suffix ? `${name.trim()}.${suffix}` : name.trim();
}
