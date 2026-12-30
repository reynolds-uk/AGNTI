// T94-08: a second reader for Today and the brief. Every test sets its own
// clock, folder and data; nothing depends on the machine's date or time zone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { todayBody, briefBody } from "../src/http/today-routes.ts";
import {
  movePromiseDue,
  promiseBriefBody,
  promiseTodayBody,
} from "../src/record/promise-actions.ts";
import { briefFromRecord } from "../src/brief/from-record.ts";
import { morningBrief } from "../src/brief/morning.ts";
import type { Brief } from "../src/brief/morning.ts";
import { briefPushText, sendBriefPush } from "../src/notify/brief-push.ts";
import type { BriefNotice } from "../src/notify/brief-push.ts";
import { attention } from "../src/attention/today.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const NOW = "2026-12-16T09:00:00.000Z";
const UNREADABLE = { status: 500, body: { error: "the record cannot be read" } };

function open(label = "second-reader") {
  const dir = mkdtempSync(join(tmpdir(), `agnti-today-brief-${label}-`));
  let current = NOW;
  const clock = () => current;
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock });
  const setNow = (iso: string) => {
    current = iso;
  };
  const done = () => {
    try {
      store.close();
    } catch {
      // A test may have closed the record itself.
    }
    rmSync(dir, { recursive: true, force: true });
  };
  return { store, setNow, done };
}

function addSource(store: RecordStore, title = "Second reader notes"): number {
  return store.addSource({ kind: "conversation", title });
}

function addCommitment(
  store: RecordStore,
  sourceId: number,
  text: string,
  fields: {
    importedAt?: string;
    confidential?: boolean;
    retractedAt?: string | null;
  } = {},
): number {
  const importedAt = fields.importedAt ?? NOW;
  const inserted = store.db
    .prepare(
      `INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at, confidential, retracted_at)
       VALUES ('commitment', ?, 'said', ?, ?, ?, ?, ?)`,
    )
    .run(
      text,
      sourceId,
      importedAt,
      importedAt,
      fields.confidential ? 1 : 0,
      fields.retractedAt ?? null,
    );
  return Number(inserted.lastInsertRowid);
}

function addJob(
  store: RecordStore,
  fields: {
    id: string;
    title: string;
    status?: string;
    createdAt?: string;
    startedAt?: string | null;
    endedAt?: string | null;
    verdict?: string | null;
  },
): void {
  store.db
    .prepare(
      `INSERT INTO jobs (id, title, lane, status, budget_pence, created_at, started_at, ended_at, verdict)
       VALUES (?, ?, 'research', ?, 0, ?, ?, ?, ?)`,
    )
    .run(
      fields.id,
      fields.title,
      fields.status ?? "queued",
      fields.createdAt ?? NOW,
      fields.startedAt ?? null,
      fields.endedAt ?? null,
      fields.verdict ?? null,
    );
}

test("a record with only confidential items leaves both replies quiet and says none of their words", () => {
  const { store, done } = open("confidential-only");
  try {
    const sourceId = addSource(store);
    addCommitment(store, sourceId, "Pay the private solicitor today", {
      confidential: true,
    });
    addCommitment(store, sourceId, "Settle the private harbour fee yesterday", {
      importedAt: "2026-12-15T09:00:00.000Z",
      confidential: true,
    });
    store.save({
      kind: "note",
      text: "Private note words",
      origin: "said",
      sourceId,
      confidential: true,
    });

    for (const reply of [
      todayBody(store.db, new Date(NOW)),
      promiseTodayBody(store.db, new Date(NOW)),
    ]) {
      assert.equal(reply.status, 200);
      assert.deepEqual((reply.body as { commitments: unknown[] }).commitments, []);
      assert.equal(JSON.stringify(reply.body).includes("solicitor"), false);
      assert.equal(JSON.stringify(reply.body).includes("harbour"), false);
    }
    for (const reply of [
      briefBody(store.db, new Date(NOW)),
      promiseBriefBody(store.db, new Date(NOW)),
    ]) {
      assert.equal(reply.status, 200);
      const body = reply.body as Brief & { madeAt: string };
      assert.equal(body.headline, "Nothing needs you this morning.");
      assert.deepEqual(body.sections, []);
      assert.equal(JSON.stringify(body).includes("solicitor"), false);
      assert.equal(JSON.stringify(body).includes("harbour"), false);
    }
  } finally {
    done();
  }
});

test("a record with only taken-back promises leaves both replies quiet", () => {
  const { store, done } = open("taken-back-only");
  try {
    const sourceId = addSource(store);
    const first = store.save({
      kind: "commitment",
      text: "Call the retired builder today",
      origin: "said",
      sourceId,
    });
    assert.equal(store.retract(first.id, 60), true);
    const second = store.save({
      kind: "commitment",
      text: "Send the withdrawn plan today",
      origin: "said",
      sourceId,
    });
    assert.equal(store.retract(second.id, 60), true);

    const today = promiseTodayBody(store.db, new Date(NOW));
    assert.equal(today.status, 200);
    assert.deepEqual((today.body as { commitments: unknown[] }).commitments, []);
    const brief = promiseBriefBody(store.db, new Date(NOW));
    assert.equal(brief.status, 200);
    assert.equal((brief.body as Brief).headline, "Nothing needs you this morning.");
    assert.deepEqual((brief.body as Brief).sections, []);
    const text = JSON.stringify(today.body) + JSON.stringify(brief.body);
    assert.equal(text.includes("retired builder"), false);
    assert.equal(text.includes("withdrawn plan"), false);
  } finally {
    done();
  }
});

test("promises due in the past, today, in ten years and with an impossible date are dated and placed rightly", () => {
  const { store, setNow, done } = open("due-dates");
  try {
    const sourceId = addSource(store);
    setNow("2026-12-15T12:00:00.000Z");
    const past = store.save({
      kind: "commitment",
      text: "Call the plumber today",
      origin: "said",
      sourceId,
    });
    setNow(NOW);
    const today = store.save({
      kind: "commitment",
      text: "Send the invoice today",
      origin: "said",
      sourceId,
    });
    const future = store.save({
      kind: "commitment",
      text: "Plan the roof for later",
      origin: "said",
      sourceId,
    });
    const impossible = store.save({
      kind: "commitment",
      text: "Pay the deposit by the 32nd",
      origin: "said",
      sourceId,
    });
    assert.equal(movePromiseDue(store, future.id, { due: "2036-12-16" }, NOW, 60).status, 201);

    const todayReply = promiseTodayBody(store.db, new Date(NOW));
    assert.equal(todayReply.status, 200);
    const commitments = (todayReply.body as {
      commitments: { id: number; text: string; due: string | null }[];
    }).commitments;
    const dueOf = (id: number) => commitments.find((entry) => entry.id === id)?.due;
    assert.equal(dueOf(past.id), "2026-12-15");
    assert.equal(dueOf(today.id), "2026-12-16");
    assert.equal(dueOf(future.id), "2036-12-16");
    assert.equal(dueOf(impossible.id), null);
    assert.equal(
      commitments.find((entry) => entry.id === impossible.id)?.text,
      "Pay the deposit by the 32nd",
    );

    const brief = promiseBriefBody(store.db, new Date(NOW));
    assert.equal(brief.status, 200);
    const body = brief.body as Brief;
    assert.deepEqual(body.sections, [
      { title: "Due today", lines: ["Send the invoice today"] },
      { title: "Overdue", lines: ["Call the plumber today"] },
    ]);
    assert.equal(body.headline, "2 things need you this morning.");
    assert.equal(JSON.stringify(body).includes("Plan the roof for later"), false);
    assert.equal(JSON.stringify(body).includes("32nd"), false);
  } finally {
    done();
  }
});

test("a promise saved at midnight exactly in summer takes that London day and one second before takes the day before", () => {
  const { store, setNow, done } = open("midnight");
  try {
    const sourceId = addSource(store);
    setNow("2026-06-15T22:59:59.000Z");
    const before = store.save({
      kind: "commitment",
      text: "Call before midnight today",
      origin: "said",
      sourceId,
    });
    setNow("2026-06-15T23:00:00.000Z");
    const exact = store.save({
      kind: "commitment",
      text: "Call at midnight today",
      origin: "said",
      sourceId,
    });

    const readAt = "2026-06-16T06:00:00.000Z";
    const todayReply = todayBody(store.db, new Date(readAt));
    assert.equal(todayReply.status, 200);
    const commitments = (todayReply.body as {
      commitments: { id: number; due: string | null }[];
    }).commitments;
    assert.equal(commitments.find((entry) => entry.id === before.id)?.due, "2026-06-15");
    assert.equal(commitments.find((entry) => entry.id === exact.id)?.due, "2026-06-16");

    const brief = briefBody(store.db, new Date(readAt));
    assert.equal(brief.status, 200);
    const body = brief.body as Brief;
    assert.deepEqual(body.sections, [
      { title: "Due today", lines: ["Call at midnight today"] },
      { title: "Overdue", lines: ["Call before midnight today"] },
    ]);
  } finally {
    done();
  }
});

test("ten thousand promises keep the newest ten for both Today and the brief", () => {
  const { store, done } = open("ten-thousand");
  try {
    const sourceId = addSource(store);
    const base = Date.parse("2026-12-16T00:00:00.000Z");
    store.db.exec("BEGIN IMMEDIATE");
    try {
      const insert = store.db.prepare(
        `INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at, confidential)
         VALUES ('commitment', ?, 'said', ?, ?, ?, 0)`,
      );
      for (let i = 0; i < 10000; i++) {
        const at = new Date(base + i * 1000).toISOString();
        const text = i >= 9990 ? `Commitment ${i} today` : `Commitment ${i}`;
        insert.run(text, sourceId, at, at);
      }
      store.db.exec("COMMIT");
    } catch (error) {
      store.db.exec("ROLLBACK");
      throw error;
    }

    const todayReply = todayBody(store.db, new Date(NOW));
    assert.equal(todayReply.status, 200);
    const commitments = (todayReply.body as {
      commitments: { text: string; due: string | null }[];
    }).commitments;
    assert.equal(commitments.length, 10);
    assert.deepEqual(
      commitments.map((entry) => entry.text),
      Array.from({ length: 10 }, (_, i) => `Commitment ${9999 - i} today`),
    );
    assert.equal(commitments.every((entry) => entry.due === "2026-12-16"), true);

    const brief = briefBody(store.db, new Date(NOW));
    assert.equal(brief.status, 200);
    const body = brief.body as Brief;
    assert.equal(body.headline, "10 things need you this morning.");
    assert.equal(body.sections.length, 1);
    assert.equal(body.sections[0].title, "Due today");
    assert.equal(body.sections[0].lines.length, 10);
    assert.equal(body.sections[0].lines[0], "Commitment 9999 today");
    assert.equal(body.sections[0].lines[9], "Commitment 9990 today");
  } finally {
    done();
  }
});

test("a job title of 100,000 characters or with control characters comes through intact", () => {
  const { store, done } = open("long-title");
  try {
    const longTitle = "T".repeat(100_000);
    // No null character here: one build of the database keeps it and another cuts the text there,
    // so a test that stores one passes on a Mac and fails on Linux.
    const controlTitle = "Build line one\nBuild line two\u001b[31m";
    addJob(store, { id: "long", title: longTitle });
    addJob(store, {
      id: "control",
      title: controlTitle,
      status: "passed",
      startedAt: "2026-12-16T07:00:00.000Z",
      endedAt: "2026-12-16T08:00:00.000Z",
      verdict: "ok",
    });

    const todayReply = todayBody(store.db, new Date(NOW));
    assert.equal(todayReply.status, 200);
    const running = (todayReply.body as {
      running: { id: string; title: string }[];
    }).running;
    assert.equal(running.find((job) => job.id === "long")?.title, longTitle);

    const brief = briefBody(store.db, new Date(NOW));
    assert.equal(brief.status, 200);
    const body = brief.body as Brief;
    const finished = body.sections.find((section) => section.title === "Finished since yesterday");
    assert.deepEqual(finished?.lines, [`${controlTitle}: passed`]);
    assert.equal(body.headline, "Nothing needs you this morning.");
  } finally {
    done();
  }
});

test("a part that throws does not blank the other part and its error text is not passed on", () => {
  const marker = "record error words that must stay private";
  const fakeDb = {
    prepare(sql: string) {
      if (String(sql).includes("ended_at, verdict")) {
        throw new Error(marker);
      }
      return { all: () => [] };
    },
  };
  const now = new Date(NOW);

  const todayReply = todayBody(fakeDb as never, now);
  assert.equal(todayReply.status, 200);
  assert.deepEqual(todayReply.body, {
    approvals: [],
    needsYou: [],
    failed: [],
    running: [],
    stuck: [],
    commitments: [],
  });

  const briefReply = briefBody(fakeDb as never, now);
  assert.deepEqual(briefReply, UNREADABLE);
  assert.equal(JSON.stringify(briefReply).includes(marker), false);
});

test("both replies hide the database error's own words when the whole record throws", () => {
  const marker = "select failed inside the record with private words";
  const fakeDb = {
    prepare() {
      throw new Error(marker);
    },
  };
  const now = new Date(NOW);

  for (const reply of [
    todayBody(fakeDb as never, now),
    briefBody(fakeDb as never, now),
  ]) {
    assert.deepEqual(reply, UNREADABLE);
    assert.equal(JSON.stringify(reply).includes(marker), false);
  }
});

test("a throwing getter in one brief entry leaves the other sections intact and its error text out", () => {
  const marker = "brief entry error words";
  const throwing = {
    get jobTitle(): string {
      throw new Error(marker);
    },
    amountPence: 100,
    expiresAt: "2026-12-16T10:00:00.000Z",
  };
  const brief = morningBrief({
    now: NOW,
    approvals: [
      throwing,
      {
        jobTitle: "Good approval",
        amountPence: 250,
        expiresAt: "2026-12-16T10:30:00.000Z",
      },
    ],
    jobs: [],
    commitments: [{ text: "Good promise today", due: "2026-12-16" }],
    scheduled: [{ title: "Good run", status: "passed" }],
  } as never);

  assert.deepEqual(brief.sections, [
    { title: "Needs your yes", lines: ["£2.50 for Good approval, by 10:30"] },
    { title: "Ran by schedule", lines: ["Good run: passed"] },
    { title: "Due today", lines: ["Good promise today"] },
  ]);
  assert.equal(JSON.stringify(brief).includes(marker), false);
});

test("no confidential words reach either reply or the phone text, which keeps counts only", async () => {
  const { store, done } = open("counts-only");
  try {
    const sourceId = addSource(store);
    addCommitment(store, sourceId, "Pay the private solicitor today", {
      confidential: true,
    });
    addCommitment(store, sourceId, "Send the public invoice today");
    addCommitment(store, sourceId, "Post the public letter today", {
      importedAt: "2026-12-15T09:00:00.000Z",
    });
    addJob(store, {
      id: "public-job",
      title: "Public job title",
      status: "passed",
      startedAt: "2026-12-16T07:00:00.000Z",
      endedAt: "2026-12-16T08:00:00.000Z",
      verdict: "ok",
    });

    const todayReply = promiseTodayBody(store.db, new Date(NOW));
    const briefReply = promiseBriefBody(store.db, new Date(NOW));
    assert.equal(todayReply.status, 200);
    assert.equal(briefReply.status, 200);
    const brief = briefReply.body as Brief & { madeAt: string };
    for (const reply of [todayReply, briefReply]) {
      const text = JSON.stringify(reply.body);
      assert.equal(text.includes("solicitor"), false);
      assert.equal(text.includes("private"), false);
    }
    assert.equal(JSON.stringify(todayReply.body).includes("public invoice"), true);
    assert.equal(JSON.stringify(brief).includes("public invoice"), true);

    const pushText = briefPushText(brief);
    assert.deepEqual(pushText, {
      title: "Your morning brief",
      body: "1 finished · 1 due today · 1 overdue",
    });
    const noticeWords = `${pushText.title}\n${pushText.body}`;
    for (const word of [
      "solicitor",
      "private",
      "public",
      "invoice",
      "letter",
      "job",
      "title",
      "£",
    ]) {
      assert.equal(noticeWords.includes(word), false, word);
    }

    const notices: BriefNotice[] = [];
    const sent = await sendBriefPush(
      async (notice) => {
        notices.push({ ...notice });
      },
      brief,
      { now: new Date(NOW), env: {} },
    );
    assert.equal(sent, true);
    assert.deepEqual(notices, [pushText]);
  } finally {
    done();
  }
});

test("asking for the same instant twice gives the same reply for Today and the brief, with promise actions", () => {
  const { store, done } = open("same-instant");
  try {
    const sourceId = addSource(store);
    const moved = store.save({
      kind: "commitment",
      text: "Send the draft tomorrow",
      origin: "said",
      sourceId,
    });
    assert.equal(movePromiseDue(store, moved.id, { due: "2026-12-20" }, NOW, 60).status, 201);
    addCommitment(store, sourceId, "Pay the rent today");
    addJob(store, {
      id: "finished",
      title: "Repeat job",
      status: "failed",
      startedAt: "2026-12-16T07:00:00.000Z",
      endedAt: "2026-12-16T08:30:00.000Z",
      verdict: "tests failed; more",
    });

    const now = new Date(NOW);
    for (const read of [todayBody, promiseTodayBody]) {
      const first = read(store.db, now);
      const second = read(store.db, now);
      assert.deepEqual(second, first);
    }
    for (const read of [briefBody, promiseBriefBody]) {
      const first = read(store.db, now);
      const second = read(store.db, now);
      assert.deepEqual(second, first);
      assert.equal((first.body as { madeAt: string }).madeAt, NOW);
    }
  } finally {
    done();
  }
});

test("the spring clock-change night keeps the London day for promises in Today and the brief", () => {
  const { store, setNow, done } = open("spring-clock");
  try {
    const sourceId = addSource(store);
    setNow("2026-03-28T23:30:00.000Z");
    const before = store.save({
      kind: "commitment",
      text: "Send today before the change",
      origin: "said",
      sourceId,
    });
    setNow("2026-03-29T00:30:00.000Z");
    const early = store.save({
      kind: "commitment",
      text: "Send today before the jump",
      origin: "said",
      sourceId,
    });
    setNow("2026-03-29T01:30:00.000Z");
    const late = store.save({
      kind: "commitment",
      text: "Send today after the jump",
      origin: "said",
      sourceId,
    });

    const readAt = "2026-03-29T09:00:00.000Z";
    const todayReply = todayBody(store.db, new Date(readAt));
    const commitments = (todayReply.body as {
      commitments: { id: number; due: string | null }[];
    }).commitments;
    const dueOf = (id: number) => commitments.find((entry) => entry.id === id)?.due;
    assert.equal(dueOf(before.id), "2026-03-28");
    assert.equal(dueOf(early.id), "2026-03-29");
    assert.equal(dueOf(late.id), "2026-03-29");

    const brief = briefBody(store.db, new Date(readAt));
    assert.deepEqual((brief.body as Brief).sections, [
      {
        title: "Due today",
        lines: ["Send today after the jump", "Send today before the jump"],
      },
      { title: "Overdue", lines: ["Send today before the change"] },
    ]);
  } finally {
    done();
  }
});

test("the autumn clock-change night keeps the London day for promises in Today and the brief", () => {
  const { store, setNow, done } = open("autumn-clock");
  try {
    const sourceId = addSource(store);
    setNow("2026-10-24T22:30:00.000Z");
    const before = store.save({
      kind: "commitment",
      text: "Send today before the fall back",
      origin: "said",
      sourceId,
    });
    setNow("2026-10-25T00:30:00.000Z");
    const firstHour = store.save({
      kind: "commitment",
      text: "Send today in the first hour",
      origin: "said",
      sourceId,
    });
    setNow("2026-10-25T01:30:00.000Z");
    const repeated = store.save({
      kind: "commitment",
      text: "Send today in the repeated hour",
      origin: "said",
      sourceId,
    });

    const readAt = "2026-10-25T09:00:00.000Z";
    const todayReply = todayBody(store.db, new Date(readAt));
    const commitments = (todayReply.body as {
      commitments: { id: number; due: string | null }[];
    }).commitments;
    const dueOf = (id: number) => commitments.find((entry) => entry.id === id)?.due;
    assert.equal(dueOf(before.id), "2026-10-24");
    assert.equal(dueOf(firstHour.id), "2026-10-25");
    assert.equal(dueOf(repeated.id), "2026-10-25");

    const brief = briefBody(store.db, new Date(readAt));
    assert.deepEqual((brief.body as Brief).sections, [
      {
        title: "Due today",
        lines: ["Send today in the repeated hour", "Send today in the first hour"],
      },
      { title: "Overdue", lines: ["Send today before the fall back"] },
    ]);
  } finally {
    done();
  }
});

// Fault: times were compared as text, so a job that finished with a time-zone offset was left out or wrongly put in.
test("a job finished with a time-zone offset is judged by its moment in the brief", () => {
  const { store, done } = open("offset-ended");
  try {
    addJob(store, {
      id: "recent-offset",
      title: "Recent offset job",
      status: "passed",
      startedAt: "2026-12-16T07:00:00.000Z",
      endedAt: "2026-12-16T09:30:00+01:00",
      verdict: "ok",
    });
    addJob(store, {
      id: "old-offset",
      title: "Old offset job",
      status: "passed",
      startedAt: "2026-12-15T06:00:00.000Z",
      endedAt: "2026-12-15T10:30:00+02:00",
      verdict: "ok",
    });
    for (const reply of [
      { body: briefFromRecord(store.db, new Date(NOW)) },
      promiseBriefBody(store.db, new Date(NOW)),
    ]) {
      const lines = (reply.body as Brief).sections.find(
        (section) => section.title === "Finished since yesterday",
      )?.lines;
      assert.deepEqual(lines, ["Recent offset job: passed"]);
    }
  } finally {
    done();
  }
});

// Fault: once any promise was moved or done, a promise with an unreadable saved time was dated from 1970.
test("a promise with an unreadable saved time keeps its current-day due date when a promise action exists", () => {
  const { store, done } = open("bad-saved-time");
  try {
    const sourceId = addSource(store);
    const broken = addCommitment(store, sourceId, "Pay the rent today", {
      importedAt: "not a time",
    });
    const other = store.save({
      kind: "commitment",
      text: "Book the room today",
      origin: "said",
      sourceId,
    });
    assert.equal(movePromiseDue(store, other.id, { due: "2026-12-20" }, NOW, 60).status, 201);

    const attentionDue = attention(store.db, NOW).commitments.find(
      (entry) => entry.id === broken,
    )?.due;
    assert.equal(attentionDue, "2026-12-16");

    const reply = promiseTodayBody(store.db, new Date(NOW));
    assert.equal(reply.status, 200);
    const due = (reply.body as {
      commitments: { id: number; due: string | null }[];
    }).commitments.find((entry) => entry.id === broken)?.due;
    assert.equal(due, "2026-12-16");
  } finally {
    done();
  }
});

// Fault: the scheduled lines compared the made time as text too.
test("finished and scheduled jobs are chosen and ordered by their moments, both ends of the day included", () => {
  const { store, done } = open("moments");
  try {
    const add = (id: string, at: string) => {
      addJob(store, { id, title: id, status: "passed", createdAt: at, endedAt: at });
      store.db.prepare(
        `INSERT INTO schedules (title, lane, ask, budget_pence, rule, next_run_at, last_job_id, created_at)
         VALUES (?, 'research', 'ask', 0, 'daily 09:00', ?, ?, ?)`,
      ).run(id, NOW, id, NOW);
    };
    add("start", "2026-12-15T10:00:00+01:00");
    add("just before", "2026-12-15T08:59:59.999Z");
    add("late by text", "2026-12-16T12:00:00+05:00");
    add("no colon", "2026-12-16T09:30:00+0100");
    add("end", "2026-12-16T04:00:00-05:00");
    add("just after", "2026-12-16T09:00:00.001Z");
    add("unreadable", "2026-12-15 not a time");
    const inOrder = ["start", "late by text", "no colon", "end"].map((id) => `${id}: passed`);
    for (const reply of [
      { body: briefFromRecord(store.db, new Date(NOW)) },
      promiseBriefBody(store.db, new Date(NOW)),
    ]) {
      const lines = (title: string) =>
        (reply.body as Brief).sections.find((section) => section.title === title)?.lines;
      assert.deepEqual(lines("Finished since yesterday"), [...inOrder].reverse());
      assert.deepEqual(lines("Ran by schedule"), inOrder);
    }
  } finally {
    done();
  }
});
