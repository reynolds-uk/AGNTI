// The rows on a project's page open what they show: Due and Recent open the
// item reader, Jobs opens that job's detail, and closing returns to the page.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  PROJECT_PAGE_OPEN_ITEM_LABEL,
  PROJECT_PAGE_OPEN_JOB_LABEL,
  parseProjectPageReply,
  projectPageGroups,
  projectPageItemAddress,
  projectPageRowAction,
} from "../src/project-page-model.ts";
import type { ProjectPageLine } from "../src/project-page-model.ts";
import { routeFromAddress } from "../src/route-model.ts";
import { readProjectPageLink } from "../src/project-page-model.ts";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

const NOW = new Date(2026, 11, 27, 12, 0, 0);

function pageReply(): unknown {
  return {
    project: {
      id: 7,
      name: "Garden room",
      life: "work",
      counts: { fact: 0, decision: 1, commitment: 1, note: 0 },
      total: 2,
      lastChanged: new Date(2026, 11, 27, 10, 0, 0).toISOString(),
    },
    due: [{ id: 21, text: "Order the timber by Friday.", due: "2026-12-28" }],
    recent: [
      {
        id: 12,
        kind: "decision",
        text: "Use cedar cladding.",
        importedAt: new Date(2026, 11, 27, 9, 0, 0).toISOString(),
        source: { title: "Site notes" },
      },
    ],
    jobs: {
      running: [
        {
          id: "job-quotes",
          title: "Compare quotes",
          lane: "research",
          status: "running",
          spentPence: 0,
          budgetPence: 200,
          model: null,
          lastStep: null,
          verdict: null,
          createdAt: new Date(2026, 11, 27, 8, 0, 0).toISOString(),
          startedAt: null,
          endedAt: null,
        },
      ],
      waiting: [],
    },
    lastChanged: new Date(2026, 11, 27, 10, 0, 0).toISOString(),
  };
}

test("each project page row gets the address or handler for the thing it shows", () => {
  const reply = parseProjectPageReply(pageReply());
  assert.ok(reply);
  const groups = projectPageGroups(reply, NOW);
  const due = groups.find((group) => group.key === "due")!.lines[0]!;
  const recent = groups.find((group) => group.key === "recent")!.lines[0]!;
  const job = groups.find((group) => group.key === "jobs")!.lines[0]!;

  assert.equal(projectPageItemAddress(7, 12), "/projects/7?item=12");
  assert.deepEqual(projectPageRowAction(7, recent), {
    kind: "item",
    id: 12,
    address: "/projects/7?item=12",
  });
  assert.deepEqual(projectPageRowAction(7, due), {
    kind: "item",
    id: 21,
    address: "/projects/7?item=21",
  });
  assert.deepEqual(projectPageRowAction(7, job), { kind: "job", id: "job-quotes" });

  assert.equal(projectPageRowAction(7, { key: "empty", title: "", line: "" }), null);
  assert.equal(projectPageRowAction(7, { key: "bad", title: "", line: "", item: { id: 0, kind: "note", kindWords: "Note", text: "", sourceTitle: "", dateWords: "", dateLine: "", label: "Note" } } as ProjectPageLine), null);
  assert.equal(PROJECT_PAGE_OPEN_ITEM_LABEL, "Open item");
  assert.equal(PROJECT_PAGE_OPEN_JOB_LABEL, "Open job detail");
});

test("a project page item address is a known project address that closes back to the page", () => {
  const address = projectPageItemAddress(7, 12);
  assert.deepEqual(routeFromAddress(address), {
    kind: "project",
    id: 7,
    path: "/projects/7?item=12",
  });
  assert.equal(readProjectPageLink("/projects/7", "?item=12"), 7);
  assert.equal(readProjectPageLink("/projects/7", ""), 7);
});

test("the project page wires every row to a real control with a chevron and screen reader words", () => {
  const page = source("project-page.tsx");
  assert.match(page, /onOpenItem\?: \(id: number\) => void;/);
  assert.match(page, /const action = projectPageRowAction\(state\.project\.id, line\);/);
  assert.match(page, /onClick=\{action === null \? undefined/);
  assert.match(page, /action\.kind === "item"[\s\S]{0,80}onOpenItem\?\.\(action\.id\)/);
  assert.match(page, /if \(onOpenJob\) onOpenJob\(action\.id\);/);
  assert.match(page, /setSelectedJobId\(action\.id\)/);
  assert.match(page, /PROJECT_PAGE_OPEN_ITEM_LABEL/);
  assert.match(page, /PROJECT_PAGE_OPEN_JOB_LABEL/);
  assert.match(page, /<ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth=\{1\.75\} \/>/);
  assert.match(page, /line\.overdue \? <Tag>Overdue<\/Tag>/);
  assert.match(page, /<JobDetailSheet[\s\S]*?open=\{selectedJob !== null\}[\s\S]*?onClose=\{\(\) => setSelectedJobId\(null\)\}/);
  assert.match(page, /onStop=\{stopOpenJob\}[\s\S]*?onRedirect=\{redirectOpenJob\}[\s\S]*?onAnswer=\{answerOpenJob\}/);
  assert.doesNotMatch(page, /<li[^>]*onClick=/);
});

test("App opens an item at the project page, keeps its scroll and returns there when it closes", () => {
  const app = source("App.tsx");
  assert.match(app, /<ProjectPage[\s\S]*?onOpenItem=\{openItem\}/);
  assert.match(app, /const openItem = \(id: number\) => \{[\s\S]*?itemAddress\(window\.location\.pathname, window\.location\.search, id\)[\s\S]*?pushAddress\(`\$\{next\}\$\{window\.location\.hash\}`\)[\s\S]*?new PopStateEvent\("popstate"\)/);
  assert.match(app, /const closingReader = previous\.itemId !== null && nextItemId === null;/);
  assert.match(app, /if \(previous\.share === null && !closingReader\) scrollByTab\.current\[previous\.tab\] = window\.scrollY;/);
  assert.match(app, /restoreScroll\.current = scrollByTab\.current\[nextTab\] \?\? 0;/);
  assert.match(app, /\}, \[tab, share, itemId\]\);/);
  assert.match(app, /<ItemReader open=\{itemId !== null\} id=\{itemId\} onClose=\{closeItem\} \/>/);
});

test("the gallery's project page rows are controls with the same handlers", () => {
  const entries = source("gallery/project-page-entries.tsx");
  assert.match(entries, /onOpenItem=\{\(\) => \{\}\}/);
  assert.match(entries, /onOpenJob=\{\(\) => \{\}\}/);
});
