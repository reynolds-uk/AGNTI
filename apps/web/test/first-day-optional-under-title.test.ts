// T66-52: the optional first-day step keeps the Optional label under its title.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

interface ElementNode {
  tag: string;
  attrs: string;
  parent: ElementNode | null;
  children: ElementNode[];
  ownText: string;
}

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

function skipString(text: string, start: number): number {
  const quote = text[start];
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === "\\") i += 2;
    else if (text[i] === quote) return i + 1;
    else i++;
  }
  return text.length;
}

function tagEnd(text: string, start: number): number {
  let i = start + 1;
  let braces = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"' || c === "'" || c === "`") {
      i = skipString(text, i);
      continue;
    }
    if (c === "{") braces++;
    else if (c === "}") braces = Math.max(0, braces - 1);
    else if (c === ">" && braces === 0) return i;
    i++;
  }
  return -1;
}

function parseJsx(fragment: string): ElementNode {
  const root: ElementNode = { tag: "#root", attrs: "", parent: null, children: [], ownText: "" };
  let current = root;
  let i = 0;
  while (i < fragment.length) {
    const lt = fragment.indexOf("<", i);
    if (lt === -1) {
      current.ownText += fragment.slice(i);
      break;
    }
    current.ownText += fragment.slice(i, lt);
    const closing = fragment.startsWith("</", lt);
    const gt = closing ? fragment.indexOf(">", lt) : tagEnd(fragment, lt);
    assert.notEqual(gt, -1, "unterminated tag in FirstDayRowView");
    if (closing) {
      const name = /^<\/\s*([A-Za-z][\w.]*)/.exec(fragment.slice(lt, gt + 1))?.[1];
      assert.ok(name, "closing tag has a name");
      assert.equal(current.tag, name, "closing tag matches the open tag");
      assert.ok(current.parent, "closing tag has an open parent");
      current = current.parent;
      i = gt + 1;
      continue;
    }
    const raw = fragment.slice(lt + 1, gt);
    const nameMatch = /^([A-Za-z][\w.]*)/.exec(raw);
    if (!nameMatch) {
      current.ownText += "<";
      i = lt + 1;
      continue;
    }
    const node: ElementNode = {
      tag: nameMatch[1]!,
      attrs: raw.slice(nameMatch[1]!.length),
      parent: current,
      children: [],
      ownText: "",
    };
    current.children.push(node);
    if (!/\/\s*$/.test(raw)) current = node;
    i = gt + 1;
  }
  assert.equal(current, root, "every tag in FirstDayRowView closes");
  return root;
}

function allNodes(root: ElementNode): ElementNode[] {
  const out: ElementNode[] = [];
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    out.push(node);
    stack.push(...node.children);
  }
  return out;
}

function owner(root: ElementNode, marker: string): ElementNode {
  const matches = allNodes(root).filter((node) => node.ownText.includes(marker));
  assert.equal(matches.length, 1, `expected ${marker} in one element`);
  return matches[0]!;
}

function lineage(node: ElementNode): ElementNode[] {
  const out: ElementNode[] = [];
  let current: ElementNode | null = node;
  while (current) {
    out.push(current);
    current = current.parent;
  }
  return out;
}

function stringLiterals(expr: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < expr.length) {
    const c = expr[i];
    if (c === '"' || c === "'" || c === "`") {
      const end = skipString(expr, i);
      out.push(expr.slice(i + 1, Math.max(i + 1, end - 1)));
      i = end;
      continue;
    }
    i++;
  }
  return out;
}

function classTokens(attrs: string): string[] {
  const match = /\bclassName\s*=\s*/.exec(attrs);
  if (!match) return [];
  const start = match.index + match[0].length;
  if (attrs[start] === '"' || attrs[start] === "'") {
    const end = skipString(attrs, start);
    return attrs.slice(start + 1, end - 1).split(/\s+/).filter(Boolean);
  }
  if (attrs[start] !== "{") return [];
  let i = start + 1;
  let depth = 1;
  while (i < attrs.length && depth > 0) {
    const c = attrs[i];
    if (c === '"' || c === "'" || c === "`") {
      i = skipString(attrs, i);
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}") depth--;
    i++;
  }
  return stringLiterals(attrs.slice(start + 1, i - 1))
    .flatMap((value) => value.split(/\s+/))
    .filter(Boolean);
}

test("the optional label sits under the title inside its column, not beside the chevron", () => {
  const view = source("screens/today-rows.tsx");
  const viewStart = view.indexOf("export function FirstDayRowView");
  const viewEnd = view.indexOf("export function ActivityRowView");
  assert.ok(viewStart >= 0 && viewEnd > viewStart, "FirstDayRowView is in today-rows.tsx");
  const rowView = view.slice(viewStart, viewEnd);

  const listStart = rowView.indexOf("<li");
  const listEnd = rowView.indexOf("</li>");
  assert.ok(listStart >= 0 && listEnd > listStart, "FirstDayRowView draws its row as a list item");
  const fragment = rowView.slice(listStart, listEnd + "</li>".length);
  const root = parseJsx(fragment);

  const title = owner(root, "{row.title}");
  const label = owner(root, "{FIRST_DAY_OPTIONAL_LABEL}");
  const titleLine = lineage(title);
  const common = lineage(label).find((node) => titleLine.includes(node));
  assert.ok(common, "the title and optional label share a parent block");
  assert.notEqual(common.tag, "button", "the optional label is not a sibling of the title inside the button");
  assert.equal(title.parent, common, "the title is inside the optional label's block");
  assert.equal(label.parent, common, "the optional label is inside the title's block");

  const columnClasses = classTokens(common.attrs);
  assert.ok(columnClasses.includes("flex-col"), "the title block is a column");
  assert.ok(columnClasses.includes("min-w-0"), "the title block can shrink inside the row");
  assert.ok(columnClasses.includes("flex-1"), "the title block takes the row's width");
  assert.ok(common.children.indexOf(title) < common.children.indexOf(label), "Optional is drawn under the title");

  const chevron = allNodes(root).find((node) => node.tag === "ChevronRight");
  assert.ok(chevron, "the row keeps its chevron");
  assert.equal(allNodes(common).includes(chevron), false, "the chevron stays outside the title column");

  const labelClasses = classTokens(label.attrs);
  assert.ok(labelClasses.includes("text-xs"), "Optional keeps its small size");
  assert.ok(labelClasses.includes("text-text-tertiary"), "Optional keeps its quiet colour");

  const titleClasses = classTokens(title.attrs);
  assert.ok(titleClasses.includes("text-md"), "the title keeps its size");
  assert.ok(titleClasses.includes("break-words"), "the title can wrap on a narrow phone");
  assert.equal(titleClasses.includes("truncate"), false, "the title is not cut short");
  assert.equal(titleClasses.includes("whitespace-nowrap"), false, "the title can wrap at 320 px");

  const labelDecl = rowView.slice(rowView.indexOf("const label ="), rowView.indexOf("return ("));
  assert.match(labelDecl, /row\.title/);
  assert.match(labelDecl, /FIRST_DAY_OPTIONAL_LABEL\.toLowerCase\(\)/);
  assert.match(labelDecl, /optional/);
  assert.match(fragment, /aria-label=\{label\}/);
});
