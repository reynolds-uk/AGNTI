// R2.3: anything credential-shaped is masked before it is written to evidence/.
type Rule = [RegExp, string | ((match: string, ...groups: string[]) => string)];

const RULES: Rule[] = [
  // user:password in a URL (the sandbox proxy's per-run credentials)
  [/([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi, "$1***:***@"],
  // bearer tokens and basic auth
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, "$1 ***"],
  // our own job keys
  [/\bagk_[A-Za-z0-9_-]{16,}/g, "agk_***"],
  // "key": "value" (JSON) where the key says it is secret: the whole quoted value, spaces and punctuation too
  [/(\"[A-Za-z0-9_]*(?:password|passwd|secret|token|api[_-]?key|access[_-]?key)[A-Za-z0-9_]*\"\s*:\s*)\"[^\"\n]{4,}\"/gi, '$1"***"'],
  // key=value, key: value and "key": "value" (JSON) where the key says it is secret
  [/\b([A-Za-z0-9_]*(?:password|passwd|secret|token|api[_-]?key|access[_-]?key)[A-Za-z0-9_]*)(\"?\s*[=:]\s*)(\"?)[^\s\"',;&]{4,}\3/gi, "$1$2$3***$3"],
  // long opaque strings (40+ base64url/hex characters), except a git commit id
  [
    /\b(?:commit:? )([0-9a-f]{40})(?![A-Za-z0-9_-])|\b[A-Za-z0-9_-]{40,}\b/g,
    (match: string, commit?: string) => (commit ? match : "***"),
  ],
];

export function maskCredentials(text: string, known: string[] = []): string {
  let out = text;
  // Exact values the helper knows are secret go first, so no pattern can miss them.
  for (const k of known.filter((s) => s.length >= 4).sort((a, b) => b.length - a.length)) out = out.split(k).join("***");
  for (const [re, to] of RULES) out = typeof to === "function" ? out.replace(re, to) : out.replace(re, to);
  return out;
}
