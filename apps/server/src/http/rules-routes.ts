import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs";
import { parseRules } from "../../../../packages/shared/src/model-rules.ts";

type Response = { status: number; body: object };

const MAX_BYTES = 16 * 1024;

/** The rules file's text, or null when it is over 16 KB. Throws when it is a link or not a plain file. */
export function readRules(file: string): string | null {
  // T99-05: a link is refused before anything is opened, the way the key files are.
  if (!lstatSync(file).isFile()) throw new Error("the rules file must be a plain file");
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    if (!fstatSync(fd).isFile()) throw new Error("the rules file must be a plain file");
    const bytes = readFileSync(fd);
    return bytes.byteLength > MAX_BYTES ? null : new TextDecoder("utf-8").decode(bytes);
  } finally {
    closeSync(fd);
  }
}

export function rulesBody(file: string | null): Response {
  if (file === null) {
    return { status: 200, body: { set: false, rules: [], errors: [] } };
  }

  let text: string | null;
  try {
    text = readRules(file);
  } catch {
    return {
      status: 200,
      body: { set: true, rules: [], errors: ["the rules file cannot be read"] },
    };
  }
  if (text === null) {
    return {
      status: 200,
      body: { set: true, rules: [], errors: ["the rules file is over 16 KB"] },
    };
  }

  const parsed = parseRules(text);
  if (parsed.ok) {
    return { status: 200, body: { set: true, rules: parsed.rules, errors: [] } };
  }
  return { status: 200, body: { set: true, rules: [], errors: parsed.errors } };
}
