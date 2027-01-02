// The requests about building: which code belongs to a project, the key to it, a new change, and what to do with one.
import type { RecordStore } from "../record/record.ts";
import { emptiedBySample } from "../packs/sample.ts";
import { titleOf } from "../chat/conversations.ts";
import { TOOL_PREFIX, howPaid } from "../ais/answerer.ts";
import type { DoorState, DoorTool } from "../ais/door-client.ts";
import type { DoorClient } from "../ais/door-client.ts";
import type { AiStore } from "../ais/store.ts";
import { LOCAL_ID } from "../ais/store.ts";
import { readChecks } from "../../../../packages/shared/src/change-rules.ts";
import { TOOLS } from "../../../../packages/engines/src/ai-door/tools.ts";
import { HOST, HostError, hostWords, isBranch, readRepo } from "./adapters/code-host.ts";
import type { CodeHost, Placed } from "./adapters/code-host.ts";
import { isSound } from "./runner.ts";
import type { BuildRunner, May } from "./runner.ts";
import type { BuildStore, Change, ChangeState } from "./store.ts";
import type { WorkLine } from "../work/line.ts";

export interface BuildingDeps { store: RecordStore; builds: BuildStore; runner: BuildRunner; host: CodeHost; ais: AiStore; door: DoorClient; line: WorkLine; now: () => string }
export interface BuildingReply { status: number; body: unknown }
const no = (error: string, status = 400): BuildingReply => ({ status, body: { error } });
const MAX_ASK = 8_000;
const FULL = "Too much is waiting already. Take something out of the line first.";

function nameOf(ask: string): string {
  const first = /^[^\n]{8,69}?[.?!](?=\s|$)/.exec(ask)?.[0];
  return titleOf(first ?? ask).replace(/\.$/, "");
}

interface Builder { id: string; name: string; company: string; model: string | null; /** Why it cannot, in words, or null. */ why: string | null }
/** The AIs that can build, with those that cannot yet and why. */
function builders(d: Pick<BuildingDeps, "ais">, door: DoorState): Builder[] {
  if (door.state !== "open") return [];
  const chosen = d.ais.get().tools;
  const why = (t: DoorTool): string | null => {
    if (!t.builds) return `It cannot build on this computer yet${t.buildsNot === null ? "" : `: ${t.buildsNot}`}.`;
    if (t.signedIn === false) return "It is signed out. Sign in under Your AIs.";
    if (t.needsModel && (chosen[t.id]?.model ?? null) === null) return "Choose a model for it under Your AIs.";
    return t.billed === "use" ? "It is signed in with a key, so AGNTI cannot see or stop what it costs." : null;
  };
  return door.tools.filter((t) => t.installed && TOOLS.some((x) => x.id === t.id && x.build !== undefined))
    .map((t) => ({ id: `${TOOL_PREFIX}${t.id}`, name: t.name, company: t.company, model: chosen[t.id]?.model ?? null, why: why(t) }));
}

const projectOf = (d: BuildingDeps, id: number): { id: number; name: string } | null => { const p = d.store.getProject(id); return p ? { id: p.id, name: p.name } : null; };

function short(d: BuildingDeps, c: Change): Record<string, unknown> {
  return {
    id: c.id, title: c.title, project: projectOf(d, c.projectId), repo: c.repo, state: c.state, step: c.step, round: c.round, did: c.did, seconds: c.state === "working" ? Math.max(0, Math.floor((Date.parse(d.now()) - Date.parse(c.startedAt)) / 1000)) : 0, aiName: c.aiName, startedAt: c.startedAt, endedAt: c.endedAt,
    problem: c.problem, sound: c.state === "ready" ? isSound(c) : null, files: c.files.length, seen: c.seen, long: c.long === true, onAt: c.state === "paused" ? c.onAt ?? null : null, resting: d.runner.resting(c.id),
  };
}
/** Whether another change can go on from this one. */
const goesOn = (c: Change | null): c is Change => c !== null && c.files.length > 0 && (c.state === "ready" || c.state === "branch");
function whole(d: BuildingDeps, c: Change): Record<string, unknown> {
  return { ...short(d, c), ask: c.ask, earlier: c.earlier === null ? null : { id: c.earlier.id, ask: c.earlier.ask, there: goesOn(d.builds.get(c.earlier.id)) }, branch: c.branch, checks: c.checks, words: c.words, problems: c.problems, left: c.left, diff: c.diff, url: c.url, behind: c.behind === true, first: !d.builds.list().some((x) => x.repo === c.repo && (x.state === "in" || x.state === "branch")), took: c.took ?? 0, pages: c.pages ?? 0 };
}

async function list(d: BuildingDeps, more: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const { door } = await d.door.lately();
  return {
    changes: d.builds.list().filter((c) => c.state !== "thrown-away").map((c) => short(d, c)), ais: builders(d, door), chat: d.ais.get().chat, tools: door.state,
    code: d.builds.allCode().flatMap(([id, c]) => { const p = projectOf(d, id); return p === null ? [] : [{ project: p, ...c }]; }),
    host: { name: HOST.name, hasKey: d.host.hasKey, keyPage: HOST.keyPage, steps: HOST.keySteps }, ...more,
  };
}

const AWAY = "The part of AGNTI that talks to your subscriptions is not running.";
/** Why this AI may not build now, in words, or null. Asked when a change is asked for, and again right before it is made. */
export async function mayBuild(d: Pick<BuildingDeps, "door" | "ais">, id: string): Promise<May> {
  const no = (words: string, away = false): May => ({ ok: false, words, away });
  const door = await d.door.look();
  if (door.state !== "open") return no(AWAY, door.state === "closed");
  const ai = builders(d, door).find((x) => x.id === id);
  if (ai === undefined || ai.id === LOCAL_ID) return no("The AI that was chosen for it is not there to build. Choose another one.");
  if (ai.why !== null) return no(`${ai.name}: ${ai.why}`);
  const paid = await howPaid(d.door, ai.id);
  return paid === "nothing more" ? { ok: true } : paid === "away" ? no(AWAY, true) : no(paid === "cannot tell" ? `${ai.name} does not say whether it runs on your plan, so AGNTI cannot see what this would cost. Choose another AI.` : `${ai.name} is not signed in to a plan of yours.`);
}

/** A line in the record about what came of it, so that every AI the owner asks later knows. */
function note(d: BuildingDeps, c: Change, words: string): void {
  if (d.store.getProject(c.projectId) === null) return;
  const said = c.words.replace(/\s+/g, " ").trim();
  d.store.save({ kind: "note", text: `${words}: ${c.title}.${said === "" ? "" : ` ${c.aiName} said: ${said}`}`.slice(0, 5_000), origin: "said", projectId: c.projectId, sourceId: d.store.addSource({ kind: "job", title: `A change to ${c.repo}`, locator: c.url ?? undefined }) });
}

/** The project for code that was added as new: the one that has this code already, or a new one named after it. One of the same name may be another client's, so it is joined only where the owner chose it. */
function projectFor(d: BuildingDeps, repo: string): number {
  const has = d.builds.allCode().find(([id, c]) => c.repo === repo && d.store.getProject(id) !== null);
  if (has !== undefined) return has[0];
  const plain = repo.slice(repo.indexOf("/") + 1).replace(/[-_.]+/g, " ").trim() || repo;
  const name = plain.charAt(0).toUpperCase() + plain.slice(1), there = d.store.listProjects(), hidden = emptiedBySample(d.store.db);
  const same = there.find((p) => p.name.toLowerCase() === name.toLowerCase());
  // One made for this code before, whose code was taken away since.
  const before = there.find((p) => (p.name === repo || p.name.startsWith(`${repo} `)) && p.life === "work" && !hidden.has(p.id) && d.builds.codeOf(p.id) === null);
  if (same !== undefined && before !== undefined) return before.id;
  return d.store.addProject(same === undefined ? name : there.some((p) => p.name === repo) ? `${repo} ${d.now().slice(0, 10)}` : repo);
}

/** Answers a request about building, or null when the address is not one of these. */
export async function buildingRoute(d: BuildingDeps, method: string, path: string, body: (keys: string[]) => Promise<Record<string, unknown> | string>): Promise<BuildingReply | null> {
  if (path === "/api/building" && method === "GET") return { status: 200, body: await list(d) };

  if (path === "/api/building/key" && (method === "PUT" || method === "DELETE")) {
    const b = await body(method === "PUT" ? ["key"] : []);
    if (typeof b === "string") return no(b);
    if (method === "DELETE") { d.builds.setKey(null); return { status: 200, body: await list(d) }; }
    const key = typeof b.key === "string" ? b.key.trim() : "";
    if (!HOST.keyShape.test(key)) return no(`That is not a key from ${HOST.name}. One begins with ${HOST.keyStart}.`);
    if (!await d.host.keyWorks(key)) return no(`${HOST.name} does not know that key. Copy it again, or make a new one.`, 409);
    d.builds.setKey(key);
    return { status: 200, body: await list(d) };
  }

  // What could be worked on and has no place here yet. Nothing of it is kept.
  if (path === "/api/building/there" && method === "GET") {
    try {
      const has = new Set(d.builds.allCode().filter(([id]) => projectOf(d, id) !== null).map(([, c]) => c.repo.toLowerCase()));
      return { status: 200, body: { there: (await d.host.mine()).filter((r) => !has.has(r.repo.toLowerCase())) } };
    } catch (e) { return no(e instanceof HostError && ["no-key", "key", "limit", "away"].includes(e.why) ? hostWords(e, "") : `${HOST.name} did not say which projects this key may see. Type the address of one.`, 409); }
  }

  const code = /^\/api\/building\/code\/(new|[1-9]\d{0,14})$/.exec(path);
  if (code && (method === "PUT" || (method === "DELETE" && code[1] !== "new"))) {
    const made = code[1] === "new", id = Number(code[1]);
    const b = await body(method === "PUT" ? ["repo", "branch", "checks"] : []);
    if (typeof b === "string") return no(b);
    if (!made && !d.store.getProject(id)) return no("no such project", 404);
    if (d.builds.damaged) return no("The list of your projects' code cannot be read, so nothing was changed.", 409);
    if (method === "DELETE") { d.builds.setCode(id, null); return { status: 200, body: await list(d) }; }
    const repo = readRepo(b.repo);
    if (repo === null) return no(`Give the address of the project on ${HOST.name}, such as ${HOST.site.slice(8)}/you/shop.`);
    if (b.branch !== undefined && b.branch !== null && !isBranch(b.branch)) return no("That is not the name of a branch.");
    const checks = b.checks === undefined || b.checks === null ? null : readChecks(b.checks);
    if (typeof checks === "string") return no(checks);
    try {
      const seen = await d.host.look(repo);
      const branch = isBranch(b.branch) ? b.branch : seen.branch;
      await d.host.head(seen.repo, branch);
      if (!seen.canWrite) return no(hostWords(new HostError("may-not"), seen.repo), 409);
      await d.host.mayWrite(seen.repo);
      // A project is made only now that its code is there and may be changed: a slip in the address leaves nothing behind.
      const at = made ? projectFor(d, seen.repo) : id;
      // Asked for as new, but there already: its branch and its checks are the owner's, and stay.
      if (!made || d.builds.codeOf(at) === null) d.builds.setCode(at, { repo: seen.repo, branch, private: seen.private, checks });
      return { status: 200, body: await list(d, { project: at }) };
    } catch (e) { return no(hostWords(e, repo), 409); }
  }

  if (path === "/api/building" && method === "POST") {
    const b = await body(["ask", "projectId", "ai", "from", "long"]);
    if (typeof b !== "string" && b.long !== undefined && typeof b.long !== "boolean") return no("long must be yes or no.");
    if (typeof b === "string") return no(b);
    const ask = typeof b.ask === "string" ? b.ask.replace(/\u0000/g, "").trim() : "";
    if (ask === "" || ask.length > MAX_ASK) return no(`Say what should change, in 1 to ${MAX_ASK.toLocaleString("en-GB")} characters.`);
    const from = b.from === undefined || b.from === null ? null : typeof b.from === "string" ? d.builds.get(b.from) : null;
    if (b.from !== undefined && b.from !== null && !goesOn(from)) return no("That change is no longer there to go on from.", 404);
    const projectId = from?.projectId ?? b.projectId;
    if (typeof projectId !== "number" || !Number.isSafeInteger(projectId) || !d.store.getProject(projectId)) return no("Choose a project.", 404);
    const its = d.builds.codeOf(projectId);
    if (its === null || (from !== null && its.repo !== from.repo)) return no("Say first where this project's code is.", 409);
    if (d.builds.key() === null) return no(hostWords(new HostError("no-key"), its.repo), 409);
    const ai = builders(d, await d.door.look()).find((x) => x.id === b.ai);
    if (ai === undefined || ai.id === LOCAL_ID) return no("Choose an AI for it.");
    if (ai.why !== null) return no(ai.why, 409);
    const paid = await howPaid(d.door, ai.id);
    if (paid !== "nothing more") return no(paid === "away" ? "The part of AGNTI that talks to your subscriptions is not running." : paid === "cannot tell" ? `${ai.name} does not say whether it runs on your plan, so AGNTI cannot see what this would cost. Choose another AI.` : `${ai.name} is not signed in to a plan of yours.`, 409);
    const change = d.builds.add({
      projectId, title: nameOf(ask), ask, earlier: from === null ? null : { id: from.id, ask: [from.earlier?.ask, from.ask].filter((x) => x !== undefined).join("\n\nThen: ").slice(-15_000) },
      repo: its.repo, branch: its.branch, commit: from?.commit ?? null, ai: ai.id, aiName: ai.name, model: ai.model, state: "waiting", step: "", round: 0, did: 0, startedAt: d.now(), endedAt: null,
      // What it goes on from is its own from now on, whatever becomes of the earlier one while this waits.
      files: structuredClone(from?.files ?? []), diff: null, checks: [], words: "", problems: [], left: [], problem: null, url: null, seen: false, ...(b.long === true ? { long: true } : {}),
    });
    if (!d.runner.ask(change)) { d.builds.keep({ ...change, state: "stopped", problem: FULL }); return no(FULL, 409); }
    return { status: 201, body: await list(d, { made: change.id }) };
  }

  const one = /^\/api\/building\/([0-9a-f-]{36})(?:\/(stop|pause|go|more|again|put-in|branch|throw-away|pages))?$/.exec(path);
  if (!one) return null;
  const c = d.builds.get(one[1]!);
  if (c === null) return no("That change is no longer here.", 404);
  if (one[2] === undefined) {
    if (method !== "GET") return null;
    if (c.state !== "working" && c.state !== "waiting" && !c.seen) { c.seen = true; d.builds.keep(c); }
    return { status: 200, body: { change: whole(d, c) } };
  }
  if (one[2] === "pages") {
    if (method !== "GET") return null;
    const pages = d.builds.pages(c.id);
    return pages === null ? no("There is no page of it to look at.", 404) : { status: 200, body: { pages } };
  }
  if (method !== "POST") return null;
  const b = await body(one[2] === "more" ? ["words"] : one[2] === "go" || one[2] === "again" ? ["ai"] : []);
  if (typeof b === "string") return no(b);
  const as = (): BuildingReply => ({ status: 200, body: { change: whole(d, d.builds.get(c.id)!) } });
  /** Another AI may go on with it: what was done is in the files, and not in an AI. */
  const pick = async (): Promise<string | Pick<Change, "ai" | "aiName" | "model">> => {
    const id = b.ai === undefined || b.ai === null ? c.ai : b.ai;
    if (typeof id !== "string") return "Choose an AI for it.";
    const not = await mayBuild(d, id);
    if (!not.ok) return not.words;
    const by = builders(d, await d.door.look()).find((x) => x.id === id);
    return by === undefined ? "Choose an AI for it." : { ai: by.id, aiName: by.name, model: by.model };
  };
  if (one[2] === "stop") {
    if (c.state === "waiting") { d.line.drop(`change:${c.id}`); d.builds.keep(c.begun === true ? { ...c, state: "paused", held: false } : { ...c, state: "stopped", endedAt: d.now(), problem: null, seen: true }); return as(); }
    // One that rests and would go on by itself does not.
    if (c.state === "paused" && c.onAt !== undefined) { const { onAt: _, ...rest } = c; d.builds.keep({ ...rest, problem: null }); return as(); }
    d.runner.halt(c.id);
    await d.runner.settled(c.id);
    return as();
  }
  if (one[2] === "pause") {
    // One that rests and would go on by itself is left where it is.
    if (c.state === "paused" && c.onAt !== undefined) { const { onAt: _, ...rest } = c; d.builds.keep({ ...rest, problem: null }); return as(); }
    if (c.state !== "working") return no("It is not being made now.", 409);
    return await d.runner.pause(c.id) ? as() : no("It could not be paused. Stop it instead, or let it finish.", 409);
  }
  if (one[2] === "more") {
    const words = typeof b.words === "string" ? b.words.replace(/\u0000/g, "").trim() : "";
    if (words === "") return no("Say what you want to add.");
    if (!["working", "waiting", "paused"].includes(c.state)) return no("It is done already. Ask for a change to it instead.", 409);
    const ask = `${c.ask}\n\nThen: ${words}`;
    if (ask.length > MAX_ASK) return no(`All that is asked for together may be at most ${MAX_ASK.toLocaleString("en-GB")} characters.`);
    const was = c.ask;
    c.ask = ask;
    d.builds.keep(c);
    // It stops where it is, and goes on at once with both.
    if (c.state === "working" && !await d.runner.pause(c.id, "go-on")) { c.ask = was; d.builds.keep(c); return no("It could not be told. Pause it first, or wait until it is done.", 409); }
    return as();
  }
  if (one[2] === "go") {
    if (c.state !== "paused" && !(c.state === "failed" && c.begun === true)) return no("It is not paused.", 409);
    const by = await pick();
    if (typeof by === "string") return no(by, 409);
    if (d.builds.get(c.id)?.state !== c.state) return as();
    return d.runner.ask({ ...c, ...by, turns: 0, spent: 0 }, true) ? as() : no(FULL, 409);
  }
  if (one[2] === "again") {
    if (!["failed", "stopped", "nothing"].includes(c.state)) return no("It is still there to go on with.", 409);
    if (d.builds.codeOf(c.projectId)?.repo !== c.repo) return no("This project's code is somewhere else now. Ask for it as a new change.", 409);
    const by = await pick();
    if (typeof by === "string") return no(by, 409);
    if (d.builds.get(c.id)?.state !== c.state) return as();
    const from = c.earlier === null ? null : d.builds.get(c.earlier.id);
    if (c.earlier !== null && !goesOn(from)) return no("The change that this one goes on from is gone. Ask in other words, and all of it is made anew.", 409);
    const { id: _old, ...same } = c;
    const fresh = d.builds.add({ ...same, ...by, state: "waiting", commit: from?.commit ?? null, step: "", round: 0, did: 0, startedAt: d.now(), endedAt: null, files: structuredClone(from?.files ?? []), diff: null, checks: [], words: "", problems: [], left: [], took: 0, pages: 0, problem: null, url: null, seen: false, tried: undefined, behind: false, begun: false, lost: false, held: false, turns: 0, spent: 0, onAt: undefined });
    if (!d.runner.ask(fresh)) { d.builds.keep({ ...fresh, state: "stopped", problem: FULL }); return no(FULL, 409); }
    // The one that did not work has nothing more to say.
    d.builds.keep({ ...c, state: "thrown-away", files: [], diff: null, seen: true });
    return { status: 201, body: { change: whole(d, d.builds.get(fresh.id)!) } };
  }
  if (one[2] === "throw-away") {
    if (c.state === "working") return no("Stop it first.", 409);
    d.line.drop(`change:${c.id}`);
    if (busy.has(c.id)) return no("It is being put in now.", 409);
    d.builds.dropPages(c.id);
    const done: ChangeState = c.state === "in" ? "in" : "thrown-away";
    d.builds.keep({ ...c, state: done, files: done === "in" ? c.files : [], diff: done === "in" ? c.diff : null, seen: true });
    return { status: 200, body: { change: whole(d, d.builds.get(c.id)!) } };
  }
  // Pressing twice puts it in once: what is asked for is taken off the list before anything is sent.
  // One that was tried on a branch of its own first goes into the main code from here as well, and not only over there.
  const may = c.state === "ready" || (c.state === "branch" && one[2] === "put-in" && c.files.length > 0);
  if (!may || busy.has(c.id)) return no(may ? "It is being put in now." : "It is not waiting to be put in.", 409);
  if (c.problems.length > 0) return no("It may not be put in as it is. Ask for a change to it first.", 409);
  busy.add(c.id);
  try {
    let as = one[2] === "branch" ? { newBranch: `agnti/${c.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "change"}-${c.id.slice(0, 6)}` } : null;
    // An earlier press may have worked without AGNTI hearing of it. Then there is nothing left to put in.
    const arrived = async (): Promise<Placed | null> => {
      for (const t of [c.tried ?? []].flat()) if (t.branch === c.branch || as !== null) {
        const there = await d.host.landed(c, t);
        if (there !== null) { as = t.branch === c.branch ? null : { newBranch: t.branch }; return there; }
      }
      return null;
    };
    const change = { repo: c.repo, branch: c.branch, commit: c.commit!, title: c.title, words: `Asked for in AGNTI, made by ${c.aiName}.`, files: c.files };
    const put = await arrived() ?? await d.host.put(change, as, (t) => { c.tried = [...[c.tried ?? []].flat(), t]; d.builds.keep(c); }).catch(async (e: unknown) => {
      // The one before may have got there just now, and be what is in the way.
      const late = await arrived().catch(() => null);
      if (late === null) throw e;
      return late;
    });
    delete c.tried;
    delete c.behind;
    c.state = as === null ? "in" : "branch";
    c.url = put.url;
    c.seen = true;
    d.builds.keep(c);
    // The ones it went on from are in it, and have nothing more to wait for.
    for (let up = c.earlier === null ? null : d.builds.get(c.earlier.id); up !== null; up = up.earlier === null ? null : d.builds.get(up.earlier.id)) {
      if (up.state === "ready") d.builds.keep({ ...up, state: "thrown-away", files: [], diff: null, seen: true });
    }
    note(d, c, as === null ? `Put into the code of ${c.repo}` : `Put on a branch of ${c.repo}`);
    return { status: 200, body: { change: whole(d, c) } };
  } catch (e) {
    if (e instanceof HostError && e.why === "moved") { c.behind = true; d.builds.keep(c); }
    return no(hostWords(e, c.repo), 409);
  } finally { busy.delete(c.id); }
}
const busy = new Set<string>();

/** What is new since the owner looked, for Today. */
export function buildingNews(builds: BuildStore): { at: string; failed: boolean; title: string; projectId: number; opens: string }[] {
  return builds.list().filter((c) => !c.seen && c.endedAt !== null && (c.state === "ready" || c.state === "nothing" || c.state === "failed" || c.state === "paused"))
    .map((c) => ({ at: c.endedAt!, failed: c.state === "failed" || c.state === "paused", title: c.title, projectId: c.projectId, opens: `/build/${c.id}` }));
}
