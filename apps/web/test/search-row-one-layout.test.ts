// A search result reads the same at every width: the title across the row,
// then one quiet line under it with the project or source and date, parted by a dot.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = readFileSync(
  fileURLToPath(new URL("../src/screens/Search.tsx", import.meta.url)),
  "utf8",
);

function resultRow(): string {
  const start = source.indexOf("function ResultRow(");
  const end = source.indexOf("\ntype KnownProject", start);
  assert.ok(start >= 0 && end > start, "expected to find ResultRow");
  return source.slice(start, end);
}

test("the search screen never switches the result row to a wide two-column grid", () => {
  assert.doesNotMatch(source, /sm:grid/);
  assert.doesNotMatch(source, /sm:col-start/);
  assert.doesNotMatch(resultRow(), /\bsm:/);
  assert.doesNotMatch(resultRow(), /\b(?:grid-cols|col-start|row-start)\b/);
});

test("a result row uses the phone layout at every width", () => {
  const row = resultRow();
  assert.match(row, /className="flex min-h-tap w-full flex-col px-4 py-3 text-left/);
  assert.match(
    row,
    /<span className="block line-clamp-2 whitespace-normal break-words text-md text-text">/,
  );
  assert.match(row, /<span className="mt-0\.5 flex flex-wrap items-baseline gap-x-1">/);
  assert.match(row, /line-clamp-2 min-w-0 whitespace-normal break-words text-md text-text-secondary/);
  assert.match(row, /<span aria-hidden="true" className="text-xs text-text-tertiary">·<\/span>/);
  assert.match(row, /<span className="whitespace-nowrap text-xs text-text-tertiary">/);
  const sourceAt = row.indexOf("<Marked parts={result.sourceParts} />");
  const dotAt = row.indexOf('<span aria-hidden="true" className="text-xs text-text-tertiary">·</span>');
  const dateAt = row.indexOf("{result.dateLine}");
  assert.ok(sourceAt >= 0 && dotAt > sourceAt && dateAt > dotAt);
});
