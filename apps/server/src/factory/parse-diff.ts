// T63-01: reads the text of a git diff into files, hunks and lines.
// It is pure: paths are text to show, never something read from disk.
export const MAX_FILES = 200;
export const MAX_LINES_PER_FILE = 2000;
export const MAX_LINE_TEXT = 400;
export const MAX_PATH = 300;

export interface DiffLine { kind: "context" | "added" | "removed"; text: string; oldLine: number | null; newLine: number | null }
export interface DiffHunk { header: string; lines: DiffLine[] }
export interface DiffFile {
  path: string;                 // the new path; for a deleted file, the old one
  oldPath: string | null;       // set only for a rename
  change: "changed" | "new" | "deleted" | "renamed";
  added: number; removed: number;
  binary: boolean;
  hunks: DiffHunk[];
  cut: boolean;                 // true when lines were left out for length
}
export interface ParsedDiff { files: DiffFile[]; added: number; removed: number; cut: boolean }

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

function cleanPath(value: string): string {
  return value.replace(CONTROL, "").slice(0, MAX_PATH);
}

function stripPrefix(value: string, prefix: string): string {
  return value.startsWith(prefix) ? value.slice(prefix.length) : value;
}

function splitGitHeader(line: string): [string, string] | null {
  const rest = line.slice("diff --git ".length);
  if (!rest.startsWith("a/")) return null;
  let last = -1;
  let sep = rest.indexOf(" b/", 2);
  while (sep !== -1) {
    const oldPath = rest.slice(2, sep);
    const newPath = rest.slice(sep + 3);
    if (oldPath === newPath) return [oldPath, newPath];
    last = sep;
    sep = rest.indexOf(" b/", sep + 1);
  }
  if (last < 2) return null;
  return [rest.slice(2, last), rest.slice(last + 3)];
}

export function parseDiff(text: string): ParsedDiff {
  const empty = { files: [], added: 0, removed: 0, cut: false };
  if (typeof text !== "string" || text === "") return empty;

  const files: DiffFile[] = [];
  let added = 0;
  let removed = 0;
  let cut = false;
  let inFile = false;
  let current: DiffFile | null = null;
  let oldCandidate = "";
  let newCandidate = "";
  let currentHunk: DiffHunk | null = null;
  let keptLines = 0;
  let oldNo = 0;
  let newNo = 0;
  let oldLeft = 0;
  let newLeft = 0;

  for (let raw of text.split("\n")) {
    if (raw.endsWith("\r")) raw = raw.slice(0, -1);
    const line = raw;

    if (line === "\\ No newline at end of file") continue;

    if (oldLeft > 0 || newLeft > 0) {
      const mark = line[0];
      let kind: DiffLine["kind"] | null = null;
      if (mark === " " && oldLeft > 0 && newLeft > 0) kind = "context";
      else if (mark === "+" && newLeft > 0) kind = "added";
      else if (mark === "-" && oldLeft > 0) kind = "removed";

      if (kind !== null) {
        let oldLine: number | null = null;
        let newLine: number | null = null;
        if (kind === "context") {
          oldLine = oldNo++;
          newLine = newNo++;
          oldLeft--;
          newLeft--;
        } else if (kind === "added") {
          newLine = newNo++;
          newLeft--;
          added++;
          if (current !== null) current.added++;
        } else {
          oldLine = oldNo++;
          oldLeft--;
          removed++;
          if (current !== null) current.removed++;
        }
        if (current !== null) {
          if (keptLines < MAX_LINES_PER_FILE) {
            keptLines++;
            if (currentHunk !== null) {
              currentHunk.lines.push({
                kind,
                text: line.slice(1, 1 + MAX_LINE_TEXT),
                oldLine,
                newLine,
              });
            }
          } else {
            current.cut = true;
            cut = true;
          }
        }
        continue;
      }
      // The hunk counts are spent or the line is not a hunk line; read it as a file line.
      oldLeft = 0;
      newLeft = 0;
    }

    if (line.startsWith("diff --git ")) {
      inFile = true;
      currentHunk = null;
      keptLines = 0;
      oldCandidate = "";
      newCandidate = "";
      oldLeft = 0;
      newLeft = 0;
      oldNo = 0;
      newNo = 0;
      if (files.length >= MAX_FILES) {
        cut = true;
        current = null;
      } else {
        const paths = splitGitHeader(line);
        oldCandidate = paths === null ? "" : cleanPath(paths[0]);
        newCandidate = paths === null ? "" : cleanPath(paths[1]);
        const file: DiffFile = {
          path: newCandidate,
          oldPath: null,
          change: "changed",
          added: 0,
          removed: 0,
          binary: false,
          hunks: [],
          cut: false,
        };
        files.push(file);
        current = file;
      }
      continue;
    }

    if (!inFile) continue;

    const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (header !== null) {
      oldNo = Number(header[1]);
      oldLeft = header[2] === undefined ? 1 : Number(header[2]);
      newNo = Number(header[3]);
      newLeft = header[4] === undefined ? 1 : Number(header[4]);
      if (current !== null) {
        const hunk: DiffHunk = { header: line, lines: [] };
        current.hunks.push(hunk);
        currentHunk = hunk;
      } else {
        currentHunk = null;
      }
      continue;
    }

    if (current === null) continue;

    if (line.startsWith("new file mode")) {
      current.change = "new";
      current.path = newCandidate;
      continue;
    }
    if (line.startsWith("deleted file mode")) {
      current.change = "deleted";
      current.path = oldCandidate;
      continue;
    }
    if (line.startsWith("rename from ")) {
      current.change = "renamed";
      current.oldPath = cleanPath(line.slice("rename from ".length));
      continue;
    }
    if (line.startsWith("rename to ")) {
      current.change = "renamed";
      current.path = cleanPath(line.slice("rename to ".length));
      continue;
    }
    if (line.startsWith("--- ")) {
      const value = line.slice(4);
      if (value === "/dev/null") {
        current.change = "new";
        oldCandidate = "";
      } else {
        oldCandidate = cleanPath(stripPrefix(value, "a/"));
        if (current.change === "deleted") current.path = oldCandidate;
        if (current.change === "renamed") current.oldPath = oldCandidate;
      }
      continue;
    }
    if (line.startsWith("+++ ")) {
      const value = line.slice(4);
      if (value === "/dev/null") {
        current.change = "deleted";
        current.path = oldCandidate;
      } else {
        newCandidate = cleanPath(stripPrefix(value, "b/"));
        if (current.change !== "deleted") current.path = newCandidate;
      }
      continue;
    }
    if (line.startsWith("Binary files ") || line === "GIT binary patch") {
      current.binary = true;
      current.hunks = [];
      currentHunk = null;
      continue;
    }
  }

  return { files, added, removed, cut };
}
