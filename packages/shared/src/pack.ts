// Checks a Project Pack's manifest. No imports: this file stands alone so the
// same rules can be used wherever a pack is read.

export interface PackFile {
  path: string;
  kind: "note" | "decision" | "fact" | "commitment";
}

export interface PackManifest {
  packVersion: 1;
  name: string;
  project?: string;
  life: "work" | "personal";
  confidential: boolean;
  /**
   * T82-01: "notes" says the files are notes written in another tool, to be read by the
   * notes rules (task boxes, wikilinks and embeds read as plain words). Left out, the files
   * are read exactly as written, which is how a pack AGNTI itself wrote is read.
   */
  readAs?: "notes" | "paragraphs";
  files: PackFile[];
}

const KINDS = new Set(["note", "decision", "fact", "commitment"]);
const TOP_KEYS = new Set(["packVersion", "name", "project", "life", "confidential", "readAs", "files"]);
const FILE_KEYS = new Set(["path", "kind"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function checkPack(x: unknown): { ok: true; pack: PackManifest } | { ok: false; errors: string[] } {
  const errors: string[] = [];

  if (!isObject(x)) {
    return { ok: false, errors: ["the pack must be an object"] };
  }

  for (const key of Object.keys(x)) {
    if (!TOP_KEYS.has(key)) errors.push(`unknown key "${key}"`);
  }

  if (!("packVersion" in x)) {
    errors.push("packVersion is required");
  } else if (x.packVersion !== 1) {
    errors.push("packVersion must be 1");
  }

  if (!("name" in x)) {
    errors.push("name is required");
  } else if (typeof x.name !== "string") {
    errors.push("name must be text");
  } else if (x.name.length < 1 || x.name.length > 80) {
    errors.push("name must be 1 to 80 characters");
  }

  if ("project" in x) {
    if (typeof x.project !== "string") {
      errors.push("project must be text");
    } else if (x.project.length < 1 || x.project.length > 80) {
      errors.push("project must be 1 to 80 characters");
    }
  }

  if (!("life" in x)) {
    errors.push("life is required");
  } else if (x.life !== "work" && x.life !== "personal") {
    errors.push('life must be "work" or "personal"');
  }

  if (!("confidential" in x)) {
    errors.push("confidential must be given as true or false");
  } else if (typeof x.confidential !== "boolean") {
    errors.push("confidential must be true or false");
  }

  if ("readAs" in x && x.readAs !== "notes" && x.readAs !== "paragraphs") {
    errors.push('readAs must be "notes" or "paragraphs"');
  }

  if (!("files" in x)) {
    errors.push("files is required");
  } else if (!Array.isArray(x.files)) {
    errors.push("files must be a list");
  } else {
    if (x.files.length < 1) errors.push("files must have at least 1 file");
    if (x.files.length > 500) errors.push("files must have at most 500 files");

    const seen = new Set<string>();
    x.files.forEach((item, i) => {
      const where = `file ${i + 1}`;
      if (!isObject(item)) {
        errors.push(`${where} must be an object`);
        return;
      }

      for (const key of Object.keys(item)) {
        if (!FILE_KEYS.has(key)) errors.push(`${where}: unknown key "${key}"`);
      }

      if (!("path" in item)) {
        errors.push(`${where}: path is required`);
      } else if (typeof item.path !== "string") {
        errors.push(`${where}: path must be text`);
      } else {
        const path = item.path;
        if (path.length === 0) errors.push(`${where}: path must not be empty`);
        if (path.length > 200) errors.push(`${where}: path must be at most 200 characters`);
        if (path.startsWith("/")) errors.push(`${where}: path must not start with "/"`);
        if (path.includes("\\")) errors.push(`${where}: path must not contain "\\"`);
        if (path.includes("..")) errors.push(`${where}: path must not contain ".."`);
        if (!path.endsWith(".md")) errors.push(`${where}: path must end with ".md"`);
        if (seen.has(path)) errors.push(`${where}: path "${path}" appears more than once`);
        seen.add(path);
      }

      if (!("kind" in item)) {
        errors.push(`${where}: kind is required`);
      } else if (typeof item.kind !== "string" || !KINDS.has(item.kind)) {
        errors.push(`${where}: kind must be note, decision, fact or commitment`);
      }
    });
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    pack: {
      packVersion: 1,
      name: x.name as string,
      ...("project" in x ? { project: x.project as string } : {}),
      life: x.life as "work" | "personal",
      confidential: x.confidential as boolean,
      ...("readAs" in x ? { readAs: x.readAs as "notes" | "paragraphs" } : {}),
      files: x.files as PackFile[],
    },
  };
}
