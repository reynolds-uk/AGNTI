import { createHash } from "node:crypto";

/** The rule lines of `pfctl -a <anchor> -s rules` output, normalised: trimmed, runs of spaces made one, empty lines and lines starting with '#' or 'No ALTQ' dropped, kept in order. */
export function normaliseRules(pfctlOutput: string): string[] {
  const lines: string[] = [];
  for (const raw of pfctlOutput.split(/\r?\n/)) {
    const line = raw.trim().replace(/\s+/g, " ");
    if (line === "" || line.startsWith("#") || line.startsWith("No ALTQ")) continue;
    lines.push(line);
  }
  return lines;
}

/** sha256 hex of the normalised lines joined with "\n". */
export function rulesHash(pfctlOutput: string): string {
  return createHash("sha256").update(normaliseRules(pfctlOutput).join("\n"), "utf8").digest("hex");
}

/** true only if the hash matches the recorded one AND at least one line starts with "block". */
export function rulesMatch(pfctlOutput: string, recordedSha256: string): boolean {
  const lines = normaliseRules(pfctlOutput);
  if (!lines.some((line) => line.startsWith("block"))) return false;
  const hash = createHash("sha256").update(lines.join("\n"), "utf8").digest("hex");
  return hash === recordedSha256;
}
