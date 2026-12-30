import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { briefFromRecord } from "../src/brief/from-record.ts";
import { briefPushText } from "../src/notify/brief-push.ts";
import { pushNotice } from "../src/notify/push.ts";

function clock(time: { value: number }) {
  return () => new Date(time.value).toISOString();
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-push-no-content-"));
  const time = { value: Date.parse("2026-12-17T09:00:00Z") };
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock(time) });
  const jobs = new JobStore(store.db, clock(time));
  const approvals = new ApprovalStore(store.db, clock(time));
  const at = (iso: string) => {
    time.value = Date.parse(iso);
  };
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { store, jobs, approvals, at, done };
}

const privateWords = ["Garden", "cladding", "12.50"] as const;

test("the brief push carries counts only, never record content", () => {
  const { store, jobs, approvals, at, done } = open();
  try {
    at("2026-12-17T08:00:00Z");
    jobs.create({
      id: "cladding-quote",
      title: "Garden room cladding quote",
      lane: "build",
      budgetPence: 100,
    });
    jobs.start("cladding-quote");
    jobs.finish("cladding-quote", "passed", "done");
    jobs.create({ id: "cladding-order", title: "Garden room cladding order", lane: "build", budgetPence: 2000 });
    jobs.start("cladding-order");
    jobs.waitFor("cladding-order", "Cladding deposit");
    approvals.create({
      id: "cladding-spend",
      jobId: "cladding-order",
      amountPence: 1250,
      reason: "Cladding deposit",
      expiresAt: "2026-12-17T10:00:00Z",
    });

    at("2026-12-17T09:00:00Z");
    const brief = briefFromRecord(store.db, new Date("2026-12-17T09:00:00Z"));
    const sent = briefPushText(brief);
    const text = JSON.stringify(sent);

    assert.equal(text.includes("1 need your yes"), true);
    assert.equal(text.includes("1 finished"), true);
    for (const word of privateWords) {
      assert.equal(text.includes(word), false);
    }
  } finally {
    done();
  }
});

test("no push notice for any kind carries record content", async () => {
  const { store, jobs, approvals, at, done } = open();
  try {
    at("2026-12-17T08:00:00Z");
    jobs.create({
      id: "cladding-quote",
      title: "Garden room cladding quote",
      lane: "build",
      budgetPence: 100,
    });
    jobs.start("cladding-quote");
    jobs.finish("cladding-quote", "passed", "done");
    approvals.create({
      id: "cladding-spend",
      jobId: "cladding-quote",
      amountPence: 1250,
      reason: "Cladding deposit",
      expiresAt: "2026-12-17T10:00:00Z",
    });

    const url = "https://push.example/Abc_123-xyz";
    const kinds = ["approval", "job-finished", "job-failed"] as const;

    for (const what of kinds) {
      const calls: Array<{ url: string; init: RequestInit }> = [];
      const fakeFetch: typeof fetch = async (input, init) => {
        calls.push({ url: String(input), init: init ?? {} });
        return { ok: true } as Response;
      };

      const sent = await pushNotice({ url }, what, fakeFetch);
      assert.equal(sent, true);
      assert.equal(calls.length, 1);

      const call = calls[0];
      assert.equal(call.url, url);
      const headers = Object.fromEntries(new Headers(call.init.headers).entries());
      const headerText = JSON.stringify(headers);
      const bodyText = JSON.stringify(call.init.body);

      for (const word of privateWords) {
        assert.equal(headerText.includes(word), false);
        assert.equal(bodyText.includes(word), false);
      }
    }
  } finally {
    done();
  }
});
