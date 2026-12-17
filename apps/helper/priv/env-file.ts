import { closeSync, fchmodSync, lstatSync, openSync, readFileSync, writeFileSync } from "node:fs";

/** Names a job may never set. */
export const RESERVED = /^(HOME|PATH|TMPDIR|.*PROXY.*)$/i;

/** Only AGNTI_ names: a job's variables reach the sandbox runtime's own Node, which is not sandboxed,
 * so names like NODE_OPTIONS or DYLD_INSERT_LIBRARIES must never get through (Review N1). */
const NAME = /^AGNTI_[A-Z0-9_]+$/;

function checkName(name: string): void {
  if (!NAME.test(name)) throw new Error(`variable not allowed (only AGNTI_ names): ${name}`);
  if (RESERVED.test(name)) throw new Error(`reserved variable name: ${name}`);
}

function checkValue(name: string, value: string): void {
  if (/[\r\n\0]/.test(value)) throw new Error(`bad value for ${name}`);
}

/** Text of the file: one NAME=value per line, sorted by name. Throws on a bad name (not ^AGNTI_[A-Z0-9_]+$, or reserved) or a value holding a newline or NUL. */
export function formatEnv(vars: Record<string, string>): string {
  const lines: string[] = [];
  for (const name of Object.keys(vars).sort()) {
    checkName(name);
    const value = vars[name];
    checkValue(name, value);
    lines.push(`${name}=${value}`);
  }
  return lines.length ? `${lines.join("\n")}\n` : "";
}

/** Parses that text back; same checks; throws on a repeated name or a line without "=". */
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (text === "") return out;
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  for (const line of lines) {
    const eq = line.indexOf("=");
    if (eq === -1) throw new Error("line without =");
    const name = line.slice(0, eq);
    const value = line.slice(eq + 1);
    checkName(name);
    checkValue(name, value);
    if (Object.prototype.hasOwnProperty.call(out, name)) throw new Error(`repeated variable name: ${name}`);
    out[name] = value;
  }
  return out;
}

/** Writes the file with mode 0o600 (create only: fails if it exists). */
export function writeEnvFile(path: string, vars: Record<string, string>): void {
  const text = formatEnv(vars);
  const fd = openSync(path, "wx", 0o600);
  try {
    fchmodSync(fd, 0o600);
    writeFileSync(fd, text);
  } finally {
    closeSync(fd);
  }
}

/** Reads it, and refuses (throws) unless its mode is exactly 0o600 and it is a regular file. */
export function readEnvFile(path: string): Record<string, string> {
  const stat = lstatSync(path);
  if (!stat.isFile()) throw new Error(`not a regular file: ${path}`);
  if ((stat.mode & 0o777) !== 0o600) throw new Error(`file mode is not 600: ${path}`);
  return parseEnv(readFileSync(path, "utf8"));
}
