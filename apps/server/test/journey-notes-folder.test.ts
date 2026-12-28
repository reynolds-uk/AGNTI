import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/http/server.ts";
import { runCli } from "./run-cli.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const FOLDER_CLI = join(ROOT, "apps/server/src/packs/from-folder-cli.ts");
const PACK_CLI = join(ROOT, "apps/server/src/packs/cli.ts");
const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

const NOTES_NAME = "Garden Notes";
const PROJECT = "Garden Notebook";
const KEY_FILE = "roof-notes.md";
const KEY_PHRASE = "larch cladding on the made-up garden studio";
const HIDDEN_PHRASE = "hidden workspace marker never arrives";
const NOTE_COUNT = 20;

type Source = { id: number; kind: string; title: string; locator: string | null };

type Item = {
  id: number;
  projectId: number | null;
  kind: string;
  text: string;
  origin: string;
  passage: string | null;
  source: Source;
};

type Hit = { item: Item; match: string };

type Project = {
  id: number;
  name: string;
  life: string;
  counts: { fact: number; decision: number; commitment: number; note: number };
  total: number;
};

type Call = <T>(path: string, init?: RequestInit) => Promise<{ status: number; body: T }>;

interface Notes {
  root: string;
  notes: string;
  data: string;
  snapshot(): Record<string, string>;
}

interface Commands {
  dry: ReturnType<typeof runCli>;
  write: ReturnType<typeof runCli>;
  check: ReturnType<typeof runCli>;
  load: ReturnType<typeof runCli>;
}

interface Journey {
  notes: Notes;
  before: Record<string, string>;
  commands: Commands;
  server: Running;
  call: Call;
}

function writeAt(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, { encoding: "utf8" });
}

function snapshot(folder: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (at: string, prefix: string): void => {
    const entries = readdirSync(at, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      const full = join(at, entry.name);
      if (entry.isDirectory()) {
        out[`${rel}/`] = "dir";
        walk(full, rel);
      } else if (entry.isFile()) {
        out[rel] = createHash("sha256").update(readFileSync(full)).digest("hex");
      }
    }
  };
  walk(folder, "");
  return out;
}

function createNotesFolder(root: string): Notes {
  const notes = join(root, NOTES_NAME);
  const data = join(root, "data");
  mkdirSync(notes, { recursive: true });

  writeAt(
    join(notes, KEY_FILE),
    [
      "---",
      "tags: [garden, decisions]",
      "aliases: [Roof choices]",
      "---",
      "# Roof notes",
      "",
      `- We chose ${KEY_PHRASE} after visiting [[Shed Plans|the shed]]. #garden`,
      "",
    ].join("\n"),
  );

  for (let i = 1; i < NOTE_COUNT; i++) {
    const name = `note-${String(i).padStart(2, "0")}.md`;
    const rel = i > 13 ? join("archive", name) : name;
    writeAt(
      join(notes, rel),
      [
        "---",
        `tags: [garden, set-${i}]`,
        "---",
        `# Note ${i}`,
        "",
        `- See [[Roof Notes|Roof choices]] for #topic-${i} in the garden folder.`,
        "",
      ].join("\n"),
    );
  }

  writeAt(join(notes, ".obsidian", "workspace.md"), `- ${HIDDEN_PHRASE} #hidden\n`);
  writeAt(join(notes, ".obsidian", "app.json"), '{"showLineNumbers":true}\n');
  writeAt(join(notes, "archive", ".trash", "old.md"), "- Old hidden note.\n");
  writeAt(join(notes, "scratch.txt"), "not a note\n");

  return { root, notes, data, snapshot: () => snapshot(notes) };
}

function makeNotes(t: TestContext): Notes {
  const root = mkdtempSync(join(tmpdir(), "agnti-journey-notes-folder-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return createNotesFolder(root);
}

function folderArgs(notes: string, write: boolean): string[] {
  return [
    "--folder",
    notes,
    "--project",
    PROJECT,
    "--life",
    "personal",
    ...(write ? ["--write"] : []),
  ];
}

function dryRun(notes: string): ReturnType<typeof runCli> {
  return runCli(FOLDER_CLI, folderArgs(notes, false));
}

function writeManifest(notes: string): ReturnType<typeof runCli> {
  return runCli(FOLDER_CLI, folderArgs(notes, true));
}

function checkPackCli(notes: string): ReturnType<typeof runCli> {
  return runCli(PACK_CLI, ["check", notes]);
}

function loadPackCli(notes: string, data: string): ReturnType<typeof runCli> {
  return runCli(PACK_CLI, [notes, data]);
}

function runCommands(notes: Notes): Commands {
  return {
    dry: dryRun(notes.notes),
    write: writeManifest(notes.notes),
    check: checkPackCli(notes.notes),
    load: loadPackCli(notes.notes, notes.data),
  };
}

function dryManifest(stdout: string): Record<string, unknown> {
  const at = stdout.indexOf("\n\nnext: ");
  return JSON.parse(at === -1 ? stdout : stdout.slice(0, at)) as Record<string, unknown>;
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const res = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(res.status, 200);
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

async function startJourney(t: TestContext): Promise<Journey> {
  const root = mkdtempSync(join(tmpdir(), "agnti-journey-notes-folder-"));
  let server: Running | null = null;
  t.after(async () => {
    if (server) await server.close();
    rmSync(root, { recursive: true, force: true });
  });

  const notes = createNotesFolder(root);
  const before = notes.snapshot();
  const commands = runCommands(notes);
  assert.equal(commands.dry.status, 0, commands.dry.stderr);
  assert.equal(commands.write.status, 0, commands.write.stderr);
  assert.equal(commands.check.status, 0, commands.check.stderr);
  assert.equal(commands.load.status, 0, commands.load.stderr);

  let at = Date.parse("2026-12-24T09:00:00.000Z");
  const now = () => new Date((at += 60_000)).toISOString();
  const s = await startServer({ dataDir: notes.data, port: 0, now });
  server = s;
  const cookie = await signIn(s.url, notes.data);
  const call: Call = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
    const res = await fetch(`${s.url}${path}`, {
      ...init,
      headers: { ...H, Origin: s.url, cookie, ...(init.headers as Record<string, string> | undefined) },
    });
    return { status: res.status, body: (await res.json()) as T };
  };
  return { notes, before, commands, server: s, call };
}

test("the notes-folder dry run describes the folder and writes nothing", (t) => {
  const dir = makeNotes(t);
  const start = dir.snapshot();

  const dry = dryRun(dir.notes);
  assert.equal(dry.status, 0, dry.stderr);
  const manifest = dryManifest(dry.stdout);
  assert.equal(manifest.packVersion, 1);
  assert.equal(manifest.name, NOTES_NAME);
  assert.equal(manifest.project, PROJECT);
  assert.equal(manifest.life, "personal");
  assert.equal(manifest.confidential, false);
  const files = manifest.files as { path: string; kind: string }[];
  assert.equal(files.length, NOTE_COUNT);
  assert.ok(files.every((file) => file.kind === "note" && file.path.endsWith(".md")));
  assert.ok(files.some((file) => file.path === KEY_FILE));
  assert.ok(files.some((file) => file.path === "archive/note-19.md"));
  assert.equal(files.some((file) => file.path.includes(".obsidian")), false);
  assert.deepEqual(leftOutOf(dry.stderr), [...LEFT_OUT].sort());
  assert.match(dry.stdout, /next: node apps\/server\/src\/packs\/cli\.ts check /);
  assert.match(dry.stdout, /next: node apps\/server\/src\/packs\/cli\.ts .*<data folder>/);
  assert.equal(existsSync(join(dir.notes, "pack.json")), false);
  assert.deepEqual(dir.snapshot(), start);
});

test("--write adds only pack.json and leaves every note byte for byte", (t) => {
  const dir = makeNotes(t);
  const start = dir.snapshot();

  const written = writeManifest(dir.notes);
  assert.equal(written.status, 0, written.stderr);
  assert.match(written.stdout, /wrote pack\.json/);
  const manifestPath = join(dir.notes, "pack.json");
  assert.equal(statSync(manifestPath).mode & 0o777, 0o600);
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { files: unknown[] };
  assert.equal(manifest.files.length, NOTE_COUNT);

  const after = dir.snapshot();
  assert.notEqual(after["pack.json"], undefined);
  delete after["pack.json"];
  assert.deepEqual(after, start);
});

/** Every made-up note has one heading, which no pack keeps. */
const LEFT_OUT = [
  ...Array.from({ length: NOTE_COUNT - 14 }, (_, i) => `archive/note-${i + 14}.md`),
  ...Array.from({ length: 13 }, (_, i) => `note-${String(i + 1).padStart(2, "0")}.md`),
  KEY_FILE,
].map((path) => `${path}: 1 item, 1 line left out because it is not a bullet point or a numbered line`);

/** A run's lines about left-out files, in name order whatever order the folder was listed in. */
function leftOutOf(text: string): string[] {
  return text.split("\n").filter((line) => line.includes("left out")).sort();
}

test("the pack command checks the written manifest and reports it ready", (t) => {
  const dir = makeNotes(t);
  assert.equal(writeManifest(dir.notes).status, 0);

  const checked = checkPackCli(dir.notes);
  assert.equal(checked.status, 0, checked.stderr);
  const lines = checked.stdout.trim().split("\n");
  assert.equal(lines[0], `pack ${NOTES_NAME}: ${NOTE_COUNT} files, ${NOTE_COUNT} items`);
  assert.equal(lines.at(-1), "ready to load");
  assert.equal(lines.length, NOTE_COUNT + 2);
  assert.deepEqual(leftOutOf(checked.stdout), [...LEFT_OUT].sort());
});

test("the pack command imports all the notes and skips them on a second run", (t) => {
  const dir = makeNotes(t);
  const start = dir.snapshot();
  assert.equal(writeManifest(dir.notes).status, 0);

  const first = loadPackCli(dir.notes, dir.data);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(
    first.stdout.split("\n")[0],
    `pack ${NOTES_NAME}: ${NOTE_COUNT} files, ${NOTE_COUNT} items, 0 unchanged`,
  );
  assert.deepEqual(leftOutOf(first.stdout), [...LEFT_OUT].sort());

  const second = loadPackCli(dir.notes, dir.data);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(
    second.stdout.trim(),
    `pack ${NOTES_NAME}: 0 files, 0 items, ${NOTE_COUNT} unchanged`,
  );

  const after = dir.snapshot();
  delete after["pack.json"];
  assert.deepEqual(after, start);
});

test("after import, search and projects show the notes with their file sources", async (t) => {
  const { call } = await startJourney(t);

  const found = await call<{ hits: Hit[] }>(`/api/search?q=${encodeURIComponent("larch cladding")}`);
  assert.equal(found.status, 200);
  assert.equal(found.body.hits.length, 1);
  const hit = found.body.hits[0];
  assert.equal(hit.match, "exact");
  assert.equal(hit.item.text.includes(KEY_PHRASE), true);
  assert.equal(hit.item.kind, "note");
  assert.equal(hit.item.origin, "said");
  assert.equal(hit.item.passage, `${KEY_FILE}:7`);
  assert.equal(hit.item.source.kind, "pack");
  assert.equal(hit.item.source.title, `${NOTES_NAME}/${KEY_FILE}`);

  const projects = await call<{ projects: Project[] }>("/api/projects");
  assert.equal(projects.status, 200);
  assert.equal(projects.body.projects.length, 1);
  assert.deepEqual(projects.body.projects[0], {
    id: hit.item.projectId,
    name: PROJECT,
    life: "personal",
    counts: { fact: 0, decision: 0, commitment: 0, note: NOTE_COUNT },
    total: NOTE_COUNT,
  });

  const items = await call<{ items: Item[] }>(`/api/projects/${hit.item.projectId}/items`);
  assert.equal(items.status, 200);
  assert.equal(items.body.items.length, NOTE_COUNT);
  const withSource = items.body.items.find((item) => item.text.includes(KEY_PHRASE));
  assert.ok(withSource);
  assert.equal(withSource.source.title, `${NOTES_NAME}/${KEY_FILE}`);
  assert.equal(withSource.passage, `${KEY_FILE}:7`);
});

test("Today and context know the notes and nothing from the hidden folder arrives", async (t) => {
  const { call } = await startJourney(t);

  const today = await call<{ commitments: { text: string }[] }>("/api/today");
  assert.equal(today.status, 200);
  assert.equal(today.body.commitments.some((entry) => entry.text.includes(HIDDEN_PHRASE)), false);

  const hiddenSearch = await call<{ hits: Hit[] }>(
    `/api/search?q=${encodeURIComponent("hidden workspace marker")}`,
  );
  assert.equal(hiddenSearch.status, 200);
  assert.deepEqual(hiddenSearch.body.hits, []);

  const hiddenContext = await call<{ sources: { text: string }[] }>(
    `/api/context?q=${encodeURIComponent("hidden workspace marker")}`,
  );
  assert.equal(hiddenContext.status, 200);
  assert.deepEqual(hiddenContext.body.sources, []);

  const context = await call<{ sources: { text: string; source: Source }[] }>(
    `/api/context?q=${encodeURIComponent("larch cladding")}`,
  );
  assert.equal(context.status, 200);
  assert.equal(context.body.sources.length, 1);
  assert.equal(context.body.sources[0].text.includes(KEY_PHRASE), true);
  assert.equal(context.body.sources[0].source.title, `${NOTES_NAME}/${KEY_FILE}`);
});

test("the whole journey from dry run to a second import adds nothing and keeps the folder", async (t) => {
  const journey = await startJourney(t);
  assert.equal(journey.commands.check.stdout.includes("ready to load"), true);
  assert.equal(journey.commands.load.stdout.includes(`${NOTE_COUNT} items`), true);

  const second = loadPackCli(journey.notes.notes, journey.notes.data);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(
    second.stdout.trim(),
    `pack ${NOTES_NAME}: 0 files, 0 items, ${NOTE_COUNT} unchanged`,
  );

  const projects = await journey.call<{ projects: Project[] }>("/api/projects");
  assert.equal(projects.body.projects.length, 1);
  assert.equal(projects.body.projects[0].total, NOTE_COUNT);
  const found = await journey.call<{ hits: Hit[] }>(
    `/api/search?q=${encodeURIComponent("larch cladding")}`,
  );
  assert.equal(found.body.hits.length, 1);

  assert.equal(existsSync(join(journey.notes.notes, "pack.json")), true);
  const after = journey.notes.snapshot();
  delete after["pack.json"];
  assert.deepEqual(after, journey.before);
});
