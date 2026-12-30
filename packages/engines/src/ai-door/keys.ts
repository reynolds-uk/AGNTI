// The keys of plans that a tool is signed in to with a key. Each is in a file of its own, which only the door's user can open,
// and is given to that one tool and to nothing else: not to a project's checks, and not to another company's tool.
import { chmodSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ToolSpec } from "./tools.ts";

export const KEY = /^[\u0021-\u007e]{8,400}$/;
export const keysFolder = (home = homedir()): string => join(home, ".agnti-ais", "keys");

export class PlanKeys {
  private readonly folder: string;
  constructor(folder: string) { this.folder = folder; }

  private at(tool: ToolSpec): string { return join(this.folder, tool.id); }

  read(tool: ToolSpec): string | null {
    if (tool.signIn.how !== "key") return null;
    try {
      const info = lstatSync(this.at(tool));
      if (!info.isFile() || (info.mode & 0o077) !== 0) return null;
      const key = readFileSync(this.at(tool), "utf8").trim();
      return KEY.test(key) ? key : null;
    } catch { return null; }
  }

  /** Whole or not at all: a door that stops half-way leaves the old one. */
  save(tool: ToolSpec, key: string): void {
    mkdirSync(this.folder, { recursive: true, mode: 0o700 });
    chmodSync(this.folder, 0o700);
    const next = `${this.at(tool)}.new`;
    rmSync(next, { force: true });
    writeFileSync(next, `${key}\n`, { mode: 0o600, flag: "wx" });
    renameSync(next, this.at(tool));
  }

  remove(tool: ToolSpec): void { rmSync(this.at(tool), { force: true }); }

  /** The tool with its key at hand, where it has one. */
  given(tool: ToolSpec): ToolSpec {
    const key = this.read(tool);
    return key === null || tool.signIn.how !== "key" ? tool : { ...tool, env: { ...tool.env, [tool.signIn.env]: key } };
  }
}
