import { readFileSync } from "node:fs";
import { parseRules } from "../../../../packages/shared/src/model-rules.ts";

type Response = { status: number; body: object };

const MAX_BYTES = 16 * 1024;

export function rulesBody(file: string | null): Response {
  if (file === null) {
    return { status: 200, body: { set: false, rules: [], errors: [] } };
  }

  let text: string;
  try {
    const bytes = readFileSync(file);
    if (bytes.byteLength > MAX_BYTES) {
      return {
        status: 200,
        body: { set: true, rules: [], errors: ["the rules file is over 16 KB"] },
      };
    }
    text = new TextDecoder("utf-8").decode(bytes);
  } catch {
    return {
      status: 200,
      body: { set: true, rules: [], errors: ["the rules file cannot be read"] },
    };
  }

  const parsed = parseRules(text);
  if (parsed.ok) {
    return { status: 200, body: { set: true, rules: parsed.rules, errors: [] } };
  }
  return { status: 200, body: { set: true, rules: [], errors: parsed.errors } };
}
