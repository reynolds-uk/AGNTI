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

test("built reference pages and llms files are not broken", () => {
  const repo = mkdtempSync(join(tmpdir(), "agnti-docs-links-"));
  try {
    const docsRoot = join(repo, "docs");
    const site = join(docsRoot, "site");
    const content = join(site, "src", "content", "docs");
    const scripts = join(site, "scripts");
    mkdirSync(join(content, "use"), { recursive: true });
    mkdirSync(scripts, { recursive: true });
    writeFileSync(join(docsRoot, "SECURITY.md"), "# Security\n\n## Reporting a problem\n\nSay it privately.\n");
    writeFileSync(join(scripts, "sync.mjs"), "const published = [\n  'SECURITY.md',\n];\n");
    writeFileSync(join(scripts, "llms.mjs"), "// writes llms.txt and the Markdown copies\n");
    const home = join(content, "index.md");
    const chat = join(content, "use", "chat.md");
    writeFileSync(chat, "# Chat\n");
    writeFileSync(
      home,
      "# Home\n\nSee [Security](/reference/security/#reporting-a-problem), [LLMs](/llms.txt), [full](/llms-full.txt), [Markdown](/use/chat.md) and [root Markdown](/index.md).\n",
    );

    const strict = spawnSync(process.execPath, [TOOL, "--docs", content, "--strict"], { encoding: "utf8" });
    assert.equal(strict.status, 0, strict.stderr + strict.stdout);
    assert.match(strict.stdout, /0 broken links\b/);

    writeFileSync(home, "# Home\n\nSee [Missing reference](/reference/missing/) and [Missing page](/use/gone/).\n");
    const missing = spawnSync(process.execPath, [TOOL, "--docs", content, "--strict"], { encoding: "utf8" });
    assert.equal(missing.status, 1, missing.stderr);
    assert.match(missing.stdout, /index\.md: \/reference\/missing\/ \(page not found\)/);
    assert.match(missing.stdout, /index\.md: \/use\/gone\/ \(page not found\)/);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
