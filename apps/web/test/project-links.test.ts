// A project is one tap from its item, an old project link still opens the same
// page, and Find in this project opens Search narrowed to that project.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { itemReaderView } from "../src/item-reader-model.ts";
import type { ReadItemData } from "../src/item-reader-model.ts";
import {
  PROJECT_PAGE_FIND_ARIA_LABEL,
  PROJECT_PAGE_FIND_LABEL,
  readProjectPageId,
  readProjectPageLink,
} from "../src/project-page-model.ts";
import { isKnownAddress, routeFromAddress, routeTab } from "../src/route-model.ts";
import {
  NO_FILTERS,
  chooseProjectFilter,
  clearProjectFilter,
  projectControl,
} from "../src/search-filters-model.ts";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

const NOW = new Date("2026-12-26T12:00:00.000Z");
const SAVED = "2026-12-25T15:30:00.000Z";

function itemWithProject(id: number): ReadItemData {
  return {
    item: {
      id: 12,
      projectId: id,
      kind: "decision",
      text: "Use oak cladding on the garden room.",
      origin: "said",
      passage: null,
      importedAt: SAVED,
      source: {
        kind: "conversation",
        title: "Call with the joiner",
        locator: null,
      },
    },
    project: { id, name: "Garden room", life: "work" },
    source: {
      kind: "conversation",
      title: "Call with the joiner",
      locator: null,
    },
  };
}

test("the item reader's Project row links to that project's own page", () => {
  const view = itemReaderView(itemWithProject(4), NOW);
  assert.equal(view.project?.id, 4);

  const component = source("item-reader.tsx");
  assert.match(component, /projectPageAddress\(project\.id\)/);
  assert.match(component, /<a href=\{projectPageAddress\(project\.id\)\}/);
  assert.match(component, /title=\{project\.name\}/);
});

test("the canonical project page address and the old query link read as the same project", () => {
  assert.equal(readProjectPageId("/projects/7"), 7);
  assert.equal(readProjectPageLink("/projects/7", ""), 7);
  assert.equal(readProjectPageLink("/projects/7", "?item=9"), 7);
  assert.equal(readProjectPageLink("/projects", "?project=7"), 7);
  assert.equal(readProjectPageLink("/projects", "project=7"), 7);
  assert.equal(readProjectPageLink("/projects/", "?project=7"), 7);
  assert.equal(readProjectPageLink("/projects", "?view=all&project=7"), 7);

  for (const [pathname, search] of [
    ["/projects", ""],
    ["/projects", "?project="],
    ["/projects", "?project=0"],
    ["/projects", "?project=-1"],
    ["/projects", "?project=1.5"],
    ["/projects", "?project=abc"],
    ["/projects", "?project=7x"],
    ["/projects/0", ""],
    ["/projects/7/items", ""],
    ["/chat", "?project=7"],
  ]) {
    assert.equal(readProjectPageLink(pathname, search), null, `${pathname}${search}`);
  }

  assert.deepEqual(routeFromAddress("/projects/7"), { kind: "project", id: 7, path: "/projects/7" });
  assert.deepEqual(routeFromAddress("/projects?project=7"), { kind: "project", id: 7, path: "/projects?project=7" });
  assert.equal(isKnownAddress("/projects/7"), true);
  assert.equal(isKnownAddress("/projects?project=7"), true);
  assert.equal(routeTab(routeFromAddress("/projects/7")), "projects");
});

test("App reads the old project link, opens the same page and replaces it with the canonical address", () => {
  const app = source("App.tsx");
  assert.match(app, /readProjectPageLink\(pathname, window\.location\.search\)/);
  assert.match(app, /const nextProject = readProjectPageLink\(window\.location\.pathname, window\.location\.search\)/);
  assert.match(app, /replaceAddress\(projectPageAddress\(id\)\)/);
  assert.match(app, /<ProjectPage[\s\S]*?onFind=\{\(project\) => openSearch\(project\)\}/);
});

test("a project's page has a quiet Find in this project action that opens Search with the project chosen", () => {
  assert.equal(PROJECT_PAGE_FIND_LABEL, "Find");
  assert.equal(PROJECT_PAGE_FIND_ARIA_LABEL, "Find in this project");
  const page = source("project-page.tsx");
  assert.match(page, /onFind\?: \(project: \{ id: number; name: string \}\) => void;/);
  assert.match(page, /<IconButton icon=\{Search\} label=\{PROJECT_PAGE_FIND_ARIA_LABEL\}[\s\S]*?onClick=\{\(\) => onFind\?\.\(project\)\}/);
  assert.match(page, /className="ml-auto"/);
  assert.doesNotMatch(page, /PROJECT_PAGE_FIND_LABEL/);

  const search = source("screens/Search.tsx");
  assert.match(search, /project\?: \{ id: number; name: string \} \| null;/);
  assert.match(search, /chooseProjectFilter\(NO_FILTERS, project\.id\)/);
  assert.match(search, /api\.search\(query, projectId\)/);
  assert.match(search, /searchInput\.current\?\.focus\(\)/);
  assert.match(search, /ref=\{searchInput\} type="search"/);
  assert.match(search, /const clearProject = \(\) => \{[\s\S]*?narrowTo\(clearProjectFilter\(filters\)\)/);

  const app = source("App.tsx");
  assert.match(app, /const \[searchProject, setSearchProject\] = useState<\{ id: number; name: string \} \| null>\(null\);/);
  assert.match(app, /const openSearch = \(project: \{ id: number; name: string \} \| null = null, ask: string \| null = null\) => \{[\s\S]*?setSearchProject\(project\);[\s\S]*?setSearching\(true\);/);
  assert.match(app, /<SearchPanel key=\{`\$\{searchVersion\}:\$\{searchProject\?\.id \?\? "all"\}`\} open=\{searching\} project=\{searchProject\} ask=\{searchAsk\} onClose=\{\(\) => setSearching\(false\)\} onOpenProject=\{openProject\} \/>/);
  // Fault: the command box searched behind the page. While it was slow nothing showed, and its late answer took the place of a newer one.
  assert.doesNotMatch(app, /api\.search\(/);
  assert.match(search, /if \(ask !== null\) void runSearch\(ask\);/);
  assert.doesNotMatch(app, /const openSearch =[\s\S]{0,200}moveToTab/);
});

test("the first search from a project carries the project number and clearing the chip widens it", () => {
  const selection = chooseProjectFilter(NO_FILTERS, 7);
  assert.deepEqual(selection, { kinds: [], projects: [7] });

  const projects = [{ id: 7, name: "Garden room" }];
  const selected = projectControl([], projects, selection);
  assert.equal(selected.selected, true);
  assert.equal(selected.label, "Garden room");
  assert.equal(selected.visible, true);
  assert.equal(selected.clearLabel, "Clear project");
  assert.deepEqual(clearProjectFilter(selection), { kinds: [], projects: [] });
});
