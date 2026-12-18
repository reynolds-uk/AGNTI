// The sandbox runtime's own variables that agnti-priv must set (R1 probe on the workshop machine, 18th December).
// sandbox-runtime 0.0.83 sets the job's TMPDIR itself and ignores the TMPDIR it is given: it takes
// CLAUDE_CODE_TMPDIR, then CLAUDE_TMPDIR, else /tmp/claude (generateProxyEnvVars in dist/sandbox/sandbox-utils.js).
// /tmp/claude does not exist for a job user and /private/tmp is denied, so an engine that makes a temp file
// (Goose, at session/new) failed with "No such file or directory". Both names point at the job's own home/tmp.
// This file sits beside agnti-priv.ts because agnti-priv is installed flat; the names check allows this one file.

/** The variables that make the sandbox runtime give the job `tmp` as its TMPDIR. */
export function runtimeTempVars(tmp: string): Record<string, string> {
  return { CLAUDE_CODE_TMPDIR: tmp, CLAUDE_TMPDIR: tmp };
}
