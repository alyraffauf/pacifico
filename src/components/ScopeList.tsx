// Scope strings carry case-sensitive NSIDs and URLs, so they are rendered
// verbatim instead of through SettingsTag, which lowercases its content.
export function ScopeList({
  scopes,
  label,
}: {
  scopes: readonly string[];
  label: string;
}) {
  return (
    <ul aria-label={label} className="flex min-w-0 flex-wrap gap-1">
      {scopes.map((scope) => (
        <li
          key={scope}
          className="max-w-full rounded bg-ctp-surface0 px-2 py-0.5 font-mono text-[0.6875rem] leading-4 break-all text-ctp-subtext0"
        >
          {scope}
        </li>
      ))}
    </ul>
  );
}
