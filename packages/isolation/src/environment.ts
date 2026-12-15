// R2.1: loopback goes through the sandbox's proxy. sandbox-runtime puts loopback in NO_PROXY, so a client
// that obeys it goes direct and is refused. The job's command clears NO_PROXY inside the sandbox,
// after sandbox-runtime has set its proxy variables, so every client sends loopback through the proxy.

/** Variables a job may inherit from the helper. Everything else is dropped. */
const KEEP = ["PATH", "LANG", "LC_ALL", "TZ", "TERM"];

export function jobEnvironment(base: Record<string, string | undefined>, home: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const k of KEEP) if (base[k]) env[k] = base[k]!;
  env.HOME = home;
  env.TMPDIR = `${home}/tmp`;
  return env;
}

/** Single-quotes a word for /bin/sh. */
export function shellWord(s: string): string {
  if (s.includes("\0")) throw new Error("NUL in a shell word");
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** The command sandbox-runtime runs: clear NO_PROXY, then the job's own program. */
export function wrappedCommand(argv: string[]): string {
  if (argv.length === 0) throw new Error("no command");
  return `NO_PROXY= no_proxy= exec ${argv.map(shellWord).join(" ")}`;
}
