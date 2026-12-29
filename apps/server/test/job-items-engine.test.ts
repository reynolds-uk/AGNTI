// A job made from the app, given items from the record, all the way through: the Record server, its link,
// the Workshop helper's real door and real engine runner (see workshop-stand-in.ts for what is a stand-in),
// the judge, and back into the record. The sandbox itself is proved only on the Workshop machine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { WORKSHOP_ADAPTER, WORKSHOP_ENGINE_VERSION, WORKSHOP_MODEL, goodAnswerFor, openWorkshop } from "./workshop-stand-in.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

const ROOF = "The roof was repaired on the 3rd of May by Hale and Sons, for 2,400 pounds.";
const BOILER = "The boiler was serviced in March. The engineer said it has about five years left.";
const SECRET = "The alarm code for the house is kept in the blue tin.";

type Detail = {
  job: { id: string; status: string; verdict: string | null; spentPence: number; lastStep: string | null; result?: string };
  steps: { line: string }[];
  given?: { id: number; name: string; kind: string | null; title: string | null; current: boolean }[];
  answerItemId?: number | null;
};

async function open(o: { helperUrl?: string; timeLimitSeconds?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-job-items-engine-"));
  const workshop = await openWorkshop();
  const tokenPath = join(dir, "helper-token");
  writeFileSync(tokenPath, `${workshop.token}\n`, { mode: 0o600 });
  chmodSync(tokenPath, 0o600);
  const server = await startServer({
    dataDir: join(dir, "data"),
    port: 0,
    link: {
      baseUrl: o.helperUrl ?? workshop.url,
      helperTokenPath: tokenPath,
      everyMs: 50,
      maxRunning: 1,
      adapter: { research: WORKSHOP_ADAPTER, build: WORKSHOP_ADAPTER },
      adapterVersion: WORKSHOP_ENGINE_VERSION,
      models: [WORKSHOP_MODEL],
      timeLimitSeconds: o.timeLimitSeconds ?? 60,
    },
  });
  const code = readFileSync(join(dir, "data", "sign-in-code.txt"), "utf8").trim();
  const signed = await fetch(`${server.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  assert.equal(signed.status, 200);
  const cookie = (signed.headers.get("set-cookie") ?? "").split(";")[0];

  const note = async (text: string, confidential = false): Promise<number> => {
    const r = await fetch(`${server.url}/api/records`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ kind: "note", text, ...(confidential ? { confidential: true } : {}) }),
    });
    assert.equal(r.status, 201, await r.clone().text());
    return ((await r.json()) as { item: { id: number } }).item.id;
  };
  const start = async (body: Record<string, unknown>) => {
    const r = await fetch(`${server.url}/api/jobs`, { method: "POST", headers: { ...H, cookie }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json()) as { job?: { id: string }; approvalId?: string | null; error?: string } };
  };
  const detail = async (id: string): Promise<Detail> => {
    const r = await fetch(`${server.url}/api/jobs/${encodeURIComponent(id)}`, { headers: { cookie } });
    assert.equal(r.status, 200);
    return (await r.json()) as Detail;
  };
  const finished = async (id: string): Promise<Detail> => {
    const end = Date.now() + 25_000;
    for (;;) {
      const d = await detail(id);
      if (d.job.status === "passed" || d.job.status === "failed" || d.job.status === "stopped") return d;
      if (Date.now() > end) throw new Error(`job ${id} is still ${d.job.status}: ${d.job.lastStep}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  return {
    server, workshop, cookie, note, start, detail, finished,
    async close() {
      await server.close();
      await workshop.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Quiet: the helper's door and the link print a line per request. */
function quiet(): () => void {
  const log = console.log;
  const error = console.error;
  const lines: string[] = [];
  console.log = (...a: unknown[]) => { lines.push(a.map(String).join(" ")); };
  console.error = (...a: unknown[]) => { lines.push(a.map(String).join(" ")); };
  quietLines = lines;
  return () => { console.log = log; console.error = error; };
}
let quietLines: string[] = [];

test("a job made from the app with two items runs on the stand-in workshop, passes, and its checked answer is kept with its source", async () => {
  const loud = quiet();
  const t = await open();
  try {
    const roof = await t.note(ROOF);
    const boiler = await t.note(BOILER);
    const secret = await t.note(SECRET, true);
    t.workshop.model.answer = goodAnswerFor(
      [{ name: `item-${roof}.md`, quote: "repaired on the 3rd of May by Hale and Sons" }, { name: `item-${boiler}.md`, quote: "about five years left" }],
      "The roof is done and the boiler has about five years left.",
    );

    const made = await t.start({
      title: "What is left on the house",
      lane: "research",
      ask: "What is left to do on the house?",
      budgetPence: 0,
      items: [roof, boiler],
      itemsPublic: true,
    });
    assert.equal(made.status, 201, made.body.error);
    assert.equal(made.body.approvalId, null, "a budget of 0 asks for no approval");
    const id = made.body.job!.id;

    const done = await t.finished(id);
    assert.equal(done.job.status, "passed", done.job.verdict ?? "");
    assert.equal(done.job.spentPence, 0);

    // The stand-in engine runner accepted the job the app made: one key at 0 pence, one model request.
    assert.equal(t.workshop.started.length, 1);
    const sent = t.workshop.started[0];
    const manifest = sent.manifest as { jobId: string; environment: { network: string }; authority: unknown; budget: unknown };
    assert.equal(manifest.jobId, id);
    assert.equal(manifest.environment.network, "gateway");
    assert.deepEqual(manifest.authority, { read: [], write: [], tools: [], mayAskFor: [] });
    assert.deepEqual(manifest.budget, { currency: "GBP", limitMinor: 0 });
    assert.equal(sent.question, "What is left to do on the house?");
    assert.deepEqual(sent.files, [{ name: `item-${roof}.md`, text: ROOF }, { name: `item-${boiler}.md`, text: BOILER }]);
    assert.equal(t.workshop.minted(), 1);
    assert.equal(t.workshop.model.calls, 1);
    const prompt = t.workshop.model.prompts[0];
    assert.ok(prompt.includes("Question: What is left to do on the house?"), "the model is asked the owner's question");
    assert.ok(prompt.includes(ROOF) && prompt.includes(BOILER));
    assert.ok(!prompt.includes("blue tin"), "a confidential item is in nothing that left the Record");
    assert.ok(!JSON.stringify(t.workshop.started).includes("blue tin"));
    assert.ok(secret > 0);

    // The answer is kept as one item: a note, inferred, whose source is the job.
    assert.equal(typeof done.answerItemId, "number");
    const item = t.server.store.get(done.answerItemId!)!;
    assert.equal(item.kind, "note");
    assert.equal(item.origin, "inferred");
    assert.equal(item.confidential, false);
    assert.equal(item.source.kind, "job");
    assert.equal(item.source.locator, `job:${id}`);
    assert.equal(item.source.title, "Job: What is left on the house");
    assert.match(item.text, /^The roof is done and the boiler has about five years left\./);
    assert.ok(item.text.includes(`item-${roof}.md: "repaired on the 3rd of May by Hale and Sons"`));
    assert.equal(done.job.result, item.text, "the job's sheet is sent the kept words");
    assert.equal(t.server.store.search("five years left").some((h) => h.item.id === item.id), true, "and it is found by search");

    // What the sheet is told: what the job was given, and every step once, in order.
    assert.deepEqual(done.given, [
      { id: roof, name: `item-${roof}.md`, kind: "note", title: ROOF, current: true },
      { id: boiler, name: `item-${boiler}.md`, kind: "note", title: BOILER, current: true },
    ]);
    const lines = done.steps.map((s) => s.line);
    assert.equal(lines[0], `Given 2 items you said are public: ${roof}, ${boiler}`);
    assert.equal(lines[1], "Sent to the job runner: 2 items, no web, no tools, may spend £0.00");
    assert.equal(lines.at(-2), "checked: passed");
    assert.equal(lines.at(-1), `Kept the checked answer in the record as item ${item.id}`);
    assert.equal(new Set(lines).size, lines.length, "no step is kept twice");

    // Nothing the server printed holds an item's words, the question or the answer.
    for (const line of quietLines) {
      assert.ok(!line.includes("Hale and Sons") && !line.includes("What is left to do") && !line.includes("five years"), line);
    }
  } finally {
    await t.close();
    loud();
  }
});

test("a failed check keeps no answer in the record: what it wrote stands on the job alone, beside the reason", async () => {
  const loud = quiet();
  const t = await open();
  try {
    const roof = await t.note(ROOF);
    t.workshop.model.answer = goodAnswerFor([{ name: `item-${roof}.md`, quote: "repaired on the 4th of June" }]);
    const made = await t.start({ title: "Roof", lane: "research", ask: "When was the roof repaired?", budgetPence: 0, items: [roof], itemsPublic: true });
    assert.equal(made.status, 201, made.body.error);
    const done = await t.finished(made.body.job!.id);
    assert.equal(done.job.status, "failed");
    assert.equal(done.job.verdict, "source 1 quote does not appear in its page");
    assert.equal(done.answerItemId, null);
    assert.equal("result" in done.job, false, "a failed job's sheet is sent no answer");
    assert.match((done as { unpassed?: string }).unpassed ?? "", /repaired on the 4th of June/, "what it wrote is sent apart, under its own name");
    const found = await fetch(`${t.server.url}/api/search?q=4th`, { headers: { cookie: t.cookie } }).then((r) => r.text());
    assert.doesNotMatch(found, /repaired on the 4th/, "and no search finds it");
    assert.equal(t.server.store.retract(roof, 3600), true);
    const later = await t.finished(made.body.job!.id);
    assert.equal((later as { unpassed?: string | null }).unpassed, null, "once a note it was given is taken back, neither are its words shown here");
    const sources = t.server.store.db.prepare("SELECT COUNT(*) AS n FROM sources WHERE kind = 'job'").get() as { n: number };
    assert.equal(sources.n, 0);
    const records = t.server.store.db.prepare("SELECT COUNT(*) AS n FROM records").get() as { n: number };
    assert.equal(records.n, 1, "only the owner's own note");
    assert.ok(done.steps.map((s) => s.line).includes("checked: failed"));
  } finally {
    await t.close();
    loud();
  }
});

test("a job the engine runner refuses finishes as failed with the workshop's words, and the next job still runs", async () => {
  const loud = quiet();
  const t = await open();
  try {
    // A research job with no items is still the web-research kind, which this runner does not do.
    const old = await t.start({ title: "Suppliers", lane: "research", ask: "Find three suppliers.", budgetPence: 0 });
    assert.equal(old.status, 201);
    const refused = await t.finished(old.body.job!.id);
    assert.equal(refused.job.status, "failed");
    assert.equal(refused.job.verdict, "the helper failed: this runner does research from supplied files only: send 1 to 10 files");
    assert.equal(t.workshop.minted(), 0, "nothing was minted");
    assert.equal(t.workshop.calls().length, 0, "and nothing was run on the workshop");

    const roof = await t.note(ROOF);
    t.workshop.model.answer = goodAnswerFor([{ name: `item-${roof}.md`, quote: "repaired on the 3rd of May" }]);
    const next = await t.start({ title: "Roof", lane: "research", ask: "When was the roof repaired?", budgetPence: 0, items: [roof], itemsPublic: true });
    assert.equal((await t.finished(next.body.job!.id)).job.status, "passed");
  } finally {
    await t.close();
    loud();
  }
});

test("Stop job ends an app-made job that is running on the workshop", async () => {
  const loud = quiet();
  const t = await open();
  try {
    const roof = await t.note(ROOF);
    // The stand-in engine never answers a question that says HANG.
    const made = await t.start({ title: "Roof", lane: "research", ask: "HANG on: when was the roof repaired?", budgetPence: 0, items: [roof], itemsPublic: true });
    const id = made.body.job!.id;
    const end = Date.now() + 20_000;
    for (;;) {
      const d = await t.detail(id);
      if (d.steps.some((s) => s.line === "the engine started")) break;
      if (Date.now() > end) throw new Error(`never started: ${d.job.status} ${d.job.lastStep}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    const stop = await fetch(`${t.server.url}/api/jobs/${id}/stop`, { method: "POST", headers: { ...H, cookie: t.cookie }, body: "{}" });
    assert.equal(stop.status, 202);
    const done = await t.finished(id);
    assert.equal(done.job.status, "stopped");
    assert.equal(done.answerItemId, null);
    assert.ok(t.workshop.calls().some((c) => c[0] === "/usr/bin/sudo" && c[3] === "stop"), "the workshop's verified stop ran");
  } finally {
    await t.close();
    loud();
  }
});

test("a job that runs past its time limit is ended by the workshop and fails with that reason; nothing is kept", async () => {
  const loud = quiet();
  // The link's own setting allows no less than 60 s; the limit is given here directly to keep the test short.
  const t = await open({ timeLimitSeconds: 1 });
  try {
    const roof = await t.note(ROOF);
    // The stand-in engine waits to be cancelled when the question says SLOW.
    const made = await t.start({ title: "Roof", lane: "research", ask: "SLOW: when was the roof repaired?", budgetPence: 0, items: [roof], itemsPublic: true });
    assert.equal(made.status, 201, made.body.error);
    const done = await t.finished(made.body.job!.id);
    assert.equal(done.job.status, "failed");
    assert.equal(done.job.verdict, "the job ran past its time limit");
    assert.equal(done.answerItemId, null);
    assert.equal((t.workshop.started[0].manifest as { environment: { timeLimitSeconds: number } }).environment.timeLimitSeconds, 1);
    assert.ok(t.workshop.calls().some((c) => c[0] === "/usr/bin/sudo" && c[3] === "stop"), "the workshop's verified stop ran");
    const sources = t.server.store.db.prepare("SELECT COUNT(*) AS n FROM sources WHERE kind = 'job'").get() as { n: number };
    assert.equal(sources.n, 0);
  } finally {
    await t.close();
    loud();
  }
});

test("with the workshop unreachable the job fails in plain words and nothing is kept", async () => {
  const loud = quiet();
  // A port nothing listens on: the helper is off.
  const t = await open({ helperUrl: "http://127.0.0.1:9" });
  try {
    const roof = await t.note(ROOF);
    const made = await t.start({ title: "Roof", lane: "research", ask: "When was the roof repaired?", budgetPence: 0, items: [roof], itemsPublic: true });
    const done = await t.finished(made.body.job!.id);
    assert.equal(done.job.status, "failed");
    assert.equal(done.job.verdict, "the job runner could not be reached: helper is unreachable");
    assert.equal(done.answerItemId, null);
    assert.equal(t.workshop.started.length, 0);
  } finally {
    await t.close();
    loud();
  }
});
