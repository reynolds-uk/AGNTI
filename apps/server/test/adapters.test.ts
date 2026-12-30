// Runs the tests that lie in the folder beside this one, which may name companies. The full run looks only in this folder.
import { readdirSync } from "node:fs";

const folder = new URL("./adapters/", import.meta.url);
for (const name of readdirSync(folder).sort()) if (name.endsWith(".test.ts")) await import(new URL(name, folder).href);
