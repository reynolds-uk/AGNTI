import { lstatSync, readFileSync, readdirSync } from "node:fs";
import type { Stats } from "node:fs";
import { join } from "node:path";
import { checkProfile } from "../../../../packages/shared/src/worker-profile.ts";
import type { WorkerProfile } from "../../../../packages/shared/src/worker-profile.ts";

const maxBytes = 64 * 1024;

export function loadProfiles(
  dir: string,
): { profiles: WorkerProfile[]; errors: string[] } {
  let names: string[];
  try {
    if (!lstatSync(dir).isDirectory()) return { profiles: [], errors: ["the profiles folder cannot be read"] };
    names = readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .sort();
  } catch {
    return { profiles: [], errors: ["the profiles folder cannot be read"] };
  }

  const profiles: WorkerProfile[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();

  for (const name of names) {
    const full = join(dir, name);
    let stat: Stats;
    try {
      stat = lstatSync(full);
    } catch {
      errors.push(`${name}: cannot be read`);
      continue;
    }

    if (!stat.isFile()) {
      errors.push(`${name}: not a regular file`);
      continue;
    }

    if (stat.size > maxBytes) {
      errors.push(`${name}: file is over 64 KB`);
      continue;
    }

    let text: string;
    try {
      text = readFileSync(full, "utf8");
    } catch {
      errors.push(`${name}: cannot be read`);
      continue;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      errors.push(`${name}: not valid JSON`);
      continue;
    }

    const checked = checkProfile(parsed);
    if (!checked.ok) {
      errors.push(`${name}: ${checked.errors.join("; ")}`);
      continue;
    }

    if (seen.has(checked.profile.id)) {
      errors.push(`${name}: duplicate id ${checked.profile.id}`);
      continue;
    }

    seen.add(checked.profile.id);
    profiles.push(checked.profile);
  }

  profiles.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { profiles, errors };
}
