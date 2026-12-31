// A stand-in for the place where code is kept, and for a company's tool that builds, for tests and for walks through the app.
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const KEY = `github_pat_${"A1b2".repeat(6)}`;
export const REPO = "sam/shop";
/** The ways its address may be typed. */
export const SPELT = [REPO, `https://github.com/${REPO}.git`, `https://github.com/${REPO}`, `github.com/${REPO}.git`, `git${"@"}github.com:${REPO}.git`, `https://github.com/${REPO}/tree/main?x=1`];
export const AI = "tool:opencode";
export const MODEL = "opencode-go/kimi-k3.1-pro";

const sha = (v: unknown): string => createHash("sha1").update(JSON.stringify(v)).digest("hex");

/** One project, kept in memory, that answers as the real place does. */
export async function codeHost(files: Record<string, string>) {
  const commits = new Map<string, { tree: Record<string, string>; parent: string | null; message: string }>();
  const trees = new Map<string, Record<string, string>>();
  const blobs = new Map<string, string>();
  const refs = new Map<string, string>();
  let waiting: (() => void) | null = null;
  const box = { canWrite: true, /** Other projects that the key's owner has. */ others: [] as string[], /** The next change of the main branch is heard of late: it is taken in when the one after it comes. */ late: false, /** No new branch may be made. */ noBranches: false, /** What the key may do, which the place does not say when it is asked about the project. */ keyWrites: true, /** The key has run out. */ keyEnded: false, /** The main branch takes nothing directly. */ closed: false, /** It has another name now. */ renamed: false, /** There is no code in it. */ empty: false, /** Files that are there and are left out of the packed code. */ unpacked: [] as string[], seen: [] as string[], keys: new Set<string>(), /** The next time a branch is written, it is done and the answer is lost. */ lose: false };
  const commit = (tree: Record<string, string>, parent: string | null, message: string): string => { const id = sha([tree, parent, message]); commits.set(id, { tree, parent, message }); trees.set(sha(tree), tree); return id; };
  refs.set("main", commit(files, null, "first"));
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; }).on("end", () => {
      const url = req.url ?? "", body = raw === "" ? {} : JSON.parse(raw);
      const say = (status: number, value: unknown): void => { if (box.lose && (req.method === "PATCH" || url.endsWith("/git/refs"))) { box.lose = false; res.destroy(); return; } res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(value)); };
      const packed = /^\/packed\/([0-9a-f]{40})$/.exec(url);
      if (packed) {
        box.keys.add(`packed:${req.headers.authorization ?? "none"}`);
        const dir = mkdtempSync(join(tmpdir(), "agnti-host-")), top = join(dir, "sam-shop-1");
        for (const [p, t] of Object.entries(commits.get(packed[1]!)!.tree)) { mkdirSync(dirname(join(top, p)), { recursive: true }); writeFileSync(join(top, p), t, { mode: p.endsWith(".sh") ? 0o755 : 0o644 }); }
        spawnSync("tar", ["-czf", join(dir, "c.tgz"), "-C", dir, "sam-shop-1"]);
        const data = readFileSync(join(dir, "c.tgz"));
        rmSync(dir, { recursive: true, force: true });
        res.writeHead(200);
        res.end(data);
        return;
      }
      if (req.headers.authorization !== `Bearer ${KEY}` || box.keyEnded) { say(401, { message: "Bad credentials" }); return; }
      box.seen.push(`${req.method} ${url}`);
      if (url.startsWith("/user/repos?")) { say(200, [{ full_name: REPO, private: true, pushed_at: "2026-12-31T10:00:00Z", permissions: { push: true } }, ...box.others.map((full_name) => ({ full_name, private: false, pushed_at: "2026-12-30T10:00:00Z", permissions: { push: true } })), { full_name: "sam/old", archived: true, permissions: { push: true } }, { full_name: "lee/theirs", permissions: { push: false } }]); return; }
      if (!url.startsWith(`/repos/${REPO}`)) { say(404, {}); return; }
      const at = url.slice(`/repos/${REPO}`.length);
      const one = /^\/git\/(ref\/heads|refs\/heads|commits)\/(.+)$/.exec(at);
      if (box.renamed) { say(301, { message: "Moved Permanently" }); return; }
      if (!box.keyWrites && req.method !== "GET") { say(403, { message: "Resource not accessible by personal access token" }); return; }
      if (box.empty && at !== "") { say(409, { message: "Git Repository is empty." }); return; }
      if (at === "") say(200, { full_name: REPO, default_branch: "main", private: true, permissions: { push: box.canWrite } });
      else if (at.startsWith("/tarball/")) { res.writeHead(302, { Location: `http://${req.headers.host}/packed/${at.slice(9)}` }); res.end(); }
      else if (one?.[1] === "ref/heads") { const id = refs.get(one[2]!); if (id === undefined) say(404, {}); else say(200, { object: { sha: id } }); }
      else if (one?.[1] === "commits") say(200, { tree: { sha: sha(commits.get(one[2]!)!.tree) } });
      else if (at.startsWith("/git/trees/")) say(200, { truncated: false, tree: [...Object.keys(trees.get(at.slice(11, 51))!), ...box.unpacked].map((path) => ({ path, mode: path.endsWith(".sh") ? "100755" : "100644" })) });
      else if (at === "/git/blobs") { const text = Buffer.from(body.content, "base64").toString("utf8"); blobs.set(sha(text), text); say(201, { sha: sha(text) }); }
      else if (at === "/git/trees") {
        const tree = { ...trees.get(body.base_tree)! };
        for (const f of body.tree) if (f.sha === null) delete tree[f.path]; else tree[f.path] = blobs.get(f.sha)!;
        trees.set(sha(tree), tree);
        say(201, { sha: sha(tree) });
      } else if (at === "/git/commits") say(201, { sha: commit(trees.get(body.tree)!, body.parents[0], body.message) });
      else if (at.startsWith("/compare/")) {
        const [from, to] = at.slice(9).split("...") as [string, string];
        let c: string | null = to;
        while (c !== null && c !== from) c = commits.get(c)?.parent ?? null;
        say(200, { status: c === null ? "diverged" : from === to ? "identical" : "ahead" });
      } else if (at === "/git/refs") { const name = body.ref.slice("refs/heads/".length); if (box.noBranches || refs.has(name) || !commits.has(body.sha)) say(422, {}); else { refs.set(name, body.sha); say(201, {}); } }
      else if (one?.[1] === "refs/heads" && req.method === "PATCH") { if (box.late) { box.late = false; waiting = () => refs.set(one[2]!, body.sha); res.destroy(); return; } waiting?.(); waiting = null; if (box.closed || body.force === true || commits.get(body.sha)!.parent !== refs.get(one[2]!)) say(422, {}); else { refs.set(one[2]!, body.sha); say(200, {}); } }
      else say(404, {});
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const port = (server.address() as { port: number }).port;
  return {
    api: `http://127.0.0.1:${port}`, box, branches: () => [...refs.keys()],
    files: (branch: string) => commits.get(refs.get(branch)!)!.tree, message: (branch: string) => commits.get(refs.get(branch)!)!.message,
    /** Somebody else puts something in. */
    push: (path: string, text: string) => { const now = refs.get("main")!; refs.set("main", commit({ ...commits.get(now)!.tree, [path]: text }, now, "another")); },
    close: () => { server.closeAllConnections(); server.close(); },
  };
}

/** Puts a stand-in for the tool in `dir`. `work` is its program: SAID is what it was told, `used`, `words` and `fs` are there. */
export function buildingTool(dir: string, work: string): void {
  writeFileSync(join(dir, "opencode"), `#!${process.execPath}
const fs = require("node:fs"), a = process.argv.slice(2);
if (a[0] === "--version") { console.log("opencode v2.7.0"); process.exit(0); }
if (a[0] === "models") { console.log(${JSON.stringify(MODEL)}); process.exit(0); }
if (a[0] === "auth") { console.log("OpenCode stored"); process.exit(0); }
const say = (e) => console.log(JSON.stringify(e)), used = (tool) => say({ type: "tool_use", part: { tool, state: { status: "completed" } } }), words = (text) => say({ type: "text", part: { text } });
let SAID = ""; process.stdin.on("data", (c) => SAID += c).on("end", async () => { ${work} });
`, { mode: 0o755 });
}
