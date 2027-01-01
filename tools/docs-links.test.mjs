// Tests for the tool that finds links between docs pages that lead nowhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { findBroken } from "./docs-links.mjs";

const TOOL = fileURLToPath(new URL("./docs-links.mjs", import.meta.url));

function page(path, body) {
  return { path, text: `---\ntitle: Example\n---\n\n${body}\n` };
}

test("a good site path and heading are not broken", () => {
  const pages = [
    page("index.md", "See [Chat](/use/chat/) and [its question part](/use/chat/#ask-a-question)."),
    page("use/chat.md", "## Ask a question\n\nSome words."),
  ];
  assert.deepEqual(findBroken(pages), []);
});

test("a good relative path and a neighbour page are not broken", () => {
  const pages = [
    page("use/chat.md", "See [Models](../run/models/) and [Work](./work.md) and [Work again](work.md)."),
    page("use/work.md", "# Work"),
    page("run/models.md", "# Models"),
  ];
  assert.deepEqual(findBroken(pages), []);
});

test("a missing page is reported", () => {
  const pages = [page("use/chat.md", "See [Gone](/use/gone/).")];
  assert.deepEqual(findBroken(pages), [
    { from: "use/chat.md", link: "/use/gone/", why: "page not found" },
  ]);
});

test("a missing heading is reported on another page and on the same page", () => {
  const pages = [
    page("use/chat.md", "See [Bad](/use/work/#not-here) and [Also bad](#missing).\n\n## Here"),
    page("use/work.md", "## Real heading"),
  ];
  assert.deepEqual(findBroken(pages), [
    { from: "use/chat.md", link: "/use/work/#not-here", why: "heading not found" },
    { from: "use/chat.md", link: "#missing", why: "heading not found" },
  ]);
});

test("outside links are skipped", () => {
  const pages = [
    page("use/chat.md", "See [Web](https://example.test/page), [Plain](http://example.test/), and [Mail](mailto:someone@example.test)."),
  ];
  assert.deepEqual(findBroken(pages), []);
});

test("links in a fenced code block are ignored, including headings", () => {
  const pages = [
    page("use/chat.md", [
      "```markdown",
      "See [Missing](/use/missing/).",
      "## Not a heading",
      "```",
      "~~~~",
      "[Also missing](/use/also-missing/)",
      "~~~~",
      "Then [Real](/use/work/#code-block-is-not-a-heading).",
    ].join("\n")),
    page("use/work.md", "# Work"),
  ];
  assert.deepEqual(findBroken(pages), [
    { from: "use/chat.md", link: "/use/work/#code-block-is-not-a-heading", why: "heading not found" },
  ]);
});

test("index.md is the root page and is reached as /", () => {
  const pages = [
    page("index.md", "# Home"),
    page("use/chat.md", "See [Home](/) and [Home again](../index.md) and [Home heading](/#home)"),
  ];
  assert.deepEqual(findBroken(pages), []);
});

test("the command prints broken links and --strict sets the exit code", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-docs-links-"));
  try {
    mkdirSync(join(dir, "use"));
    const good = join(dir, "index.md");
    const broken = join(dir, "use", "chat.md");
    writeFileSync(good, "# Home\n\nSee [Chat](/use/chat/).\n");
    writeFileSync(broken, "# Chat\n\nSee [Gone](/use/gone/).\n");

    const loose = spawnSync(process.execPath, [TOOL, "--docs", dir], { encoding: "utf8" });
    assert.equal(loose.status, 0, loose.stderr);
    assert.match(loose.stdout, /use\/chat\.md: \/use\/gone\/ \(page not found\)/);
    assert.match(loose.stdout, /1 broken link\b/);

    const strictFail = spawnSync(process.execPath, [TOOL, "--docs", dir, "--strict"], { encoding: "utf8" });
    assert.equal(strictFail.status, 1, strictFail.stderr);
    assert.match(strictFail.stdout, /1 broken link\b/);

    writeFileSync(broken, "# Chat\n\nSee [Home](/).\n");
    const strictPass = spawnSync(process.execPath, [TOOL, "--docs", dir, "--strict"], { encoding: "utf8" });
    assert.equal(strictPass.status, 0, strictPass.stderr);
    assert.match(strictPass.stdout, /0 broken links\b/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a picture, a file of the code and a page outside the folder are looked for on the disk", () => {
  const repo = mkdtempSync(join(tmpdir(), "agnti-docs-links-"));
  try {
    const docs = join(repo, "docs");
    mkdirSync(join(docs, "images"), { recursive: true });
    writeFileSync(join(repo, "LICENSE"), "words\n");
    writeFileSync(join(docs, "images", "today.png"), "picture\n");
    writeFileSync(join(docs, "home.md"), "# Home\n\n![Today](images/today.png) under the [licence](../LICENSE).\n");
    const good = spawnSync(process.execPath, [TOOL, "--docs", docs, "--strict"], { encoding: "utf8" });
    assert.equal(good.status, 0, good.stderr + good.stdout);

    writeFileSync(join(docs, "home.md"), "# Home\n\n![Chat](images/chat.png) under the [notice](../NOTICE).\n");
    const bad = spawnSync(process.execPath, [TOOL, "--docs", docs, "--strict"], { encoding: "utf8" });
    assert.equal(bad.status, 1, bad.stderr);
    assert.match(bad.stdout, /home\.md: images\/chat\.png \(page not found\)/);
    assert.match(bad.stdout, /home\.md: \.\.\/NOTICE \(page not found\)/);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
