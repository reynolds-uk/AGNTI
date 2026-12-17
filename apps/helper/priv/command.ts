// The job's command line for the sandbox runtime, built on the root side.
// The same rules as packages/isolation/src/environment.ts, kept here so agnti-priv
// imports nothing outside its own folder (it is installed root-owned on its own).

/** Single-quotes a word for /bin/sh. */
export function shellWord(s: string): string {
  if (s.includes("\0")) throw new Error("NUL in a shell word");
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** Clears NO_PROXY inside the sandbox, so loopback goes through its proxy (R2.1), then runs the job's program. */
export function wrappedCommand(argv: string[]): string {
  if (argv.length === 0) throw new Error("no command");
  return `NO_PROXY= no_proxy= exec ${argv.map(shellWord).join(" ")}`;
}
