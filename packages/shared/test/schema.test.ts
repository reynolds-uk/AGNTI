import { test } from "node:test";
import assert from "node:assert/strict";
import { validate } from "../src/schema.ts";
import type { Schema } from "../src/schema.ts";

const passes = (schema: Schema, value: unknown) => {
  assert.deepEqual(validate(schema, value), []);
};

const fails = (schema: Schema, value: unknown, path = "$", message?: RegExp) => {
  const problems = validate(schema, value);
  assert.ok(problems.length > 0, "expected at least one problem");
  for (const problem of problems) assert.equal(problem.path, path, JSON.stringify(problem));
  if (message) assert.match(problems[0].message, message);
  return problems;
};

test("metadata keywords are accepted and ignored", () => {
  const schema: Schema = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "urn:agnti:test:1",
    title: "Test schema",
    description: "Metadata only.",
  };
  passes(schema, "anything");
  passes(schema, { any: 1 });
});

test("type checks each JSON type", () => {
  passes({ type: "string" }, "text");
  fails({ type: "string" }, 7, "$", /must be string, not integer/);

  passes({ type: "number" }, 1.5);
  passes({ type: "number" }, 2);
  fails({ type: "number" }, "2", "$", /must be number, not string/);

  passes({ type: "integer" }, 2);
  fails({ type: "integer" }, 1.5, "$", /must be integer, not number/);

  passes({ type: "boolean" }, true);
  fails({ type: "boolean" }, "true", "$", /must be boolean, not string/);

  passes({ type: "null" }, null);
  fails({ type: "null" }, 0, "$", /must be null, not integer/);

  passes({ type: "array" }, []);
  fails({ type: "array" }, {}, "$", /must be array, not object/);

  passes({ type: "object" }, {});
  fails({ type: "object" }, [], "$", /must be object, not array/);
});

test("const requires the exact value", () => {
  passes({ const: "fixed" }, "fixed");
  fails({ const: "fixed" }, "other", "$", /must be "fixed"/);

  passes({ const: 1 }, 1);
  fails({ const: 1 }, 2, "$", /must be 1/);
});

test("enum requires one of the listed values", () => {
  passes({ enum: ["a", "b"] }, "b");
  fails({ enum: ["a", "b"] }, "c", "$", /must be one of a, b/);
});

test("required refuses a missing property", () => {
  passes({ type: "object", required: ["a"] }, { a: 1 });
  fails({ type: "object", required: ["a"] }, {}, "$", /a is required/);
});

test("properties validates declared properties", () => {
  const schema: Schema = {
    type: "object",
    properties: {
      a: {
        type: "object",
        properties: { b: { type: "string" } },
      },
    },
  };
  passes(schema, { a: { b: "ok" } });
  fails(schema, { a: { b: 1 } }, "$.a.b", /must be string/);
});

test("additionalProperties false refuses an extra key", () => {
  const schema: Schema = {
    type: "object",
    properties: { a: { type: "string" } },
    additionalProperties: false,
  };
  passes(schema, { a: "ok" });
  fails(schema, { a: "ok", extra: true }, "$.extra", /extra is not allowed/);

  // Without additionalProperties, extra keys are allowed.
  passes({ type: "object", properties: { a: { type: "string" } } }, { a: "ok", extra: true });
});

test("items validates each array item", () => {
  passes({ type: "array", items: { type: "number" } }, [1, 2.5]);
  fails({ type: "array", items: { type: "number" } }, [1, "x"], "$[1]", /must be number/);
});

test("minItems and maxItems bound the array length", () => {
  passes({ type: "array", minItems: 1 }, [1]);
  fails({ type: "array", minItems: 1 }, [], "$", /must have at least 1 item/);

  passes({ type: "array", maxItems: 1 }, [1]);
  fails({ type: "array", maxItems: 1 }, [1, 2], "$", /must have at most 1 item/);
});

test("minLength and maxLength bound the string length", () => {
  passes({ type: "string", minLength: 2 }, "ab");
  fails({ type: "string", minLength: 2 }, "a", "$", /must be at least 2 characters/);

  passes({ type: "string", maxLength: 2 }, "ab");
  fails({ type: "string", maxLength: 2 }, "abc", "$", /must be at most 2 characters/);
});

test("pattern matches the whole string against the expression", () => {
  passes({ type: "string", pattern: "^[a-z]+$" }, "abc");
  fails({ type: "string", pattern: "^[a-z]+$" }, "AB", "$", /does not match/);
});

test("minimum and maximum bound the number", () => {
  passes({ type: "number", minimum: 5 }, 5);
  fails({ type: "number", minimum: 5 }, 4.5, "$", /must be at least 5/);

  passes({ type: "number", maximum: 5 }, 5);
  fails({ type: "number", maximum: 5 }, 5.5, "$", /must be at most 5/);
});

test("format date-time requires a date, time and time zone", () => {
  passes({ type: "string", format: "date-time" }, "2026-12-16T09:00:00Z");
  passes({ type: "string", format: "date-time" }, "2026-12-16T09:00:00.123+01:00");
  fails({ type: "string", format: "date-time" }, "2026-12-16 09:00", "$", /date and time with a time zone/);
  fails({ type: "string", format: "date-time" }, "2026-12-16T09:00:00", "$", /time zone/);
});

test("an unknown schema keyword is refused", () => {
  assert.throws(() => validate({ oneOf: [] }, 1), /schema keyword not supported: oneOf/);
});

test("paths point at the failing value, including inside arrays", () => {
  const schema: Schema = {
    type: "object",
    properties: {
      a: {
        type: "object",
        properties: {
          b: {
            type: "array",
            items: { type: "number" },
          },
        },
      },
    },
  };
  passes(schema, { a: { b: [1, 2, 3] } });
  const problems = fails(schema, { a: { b: [1, 2, "x"] } }, "$.a.b[2]", /must be number/);
  assert.equal(problems.length, 1);

  const deep: Schema = {
    type: "object",
    properties: {
      a: {
        type: "object",
        properties: {
          b: {
            type: "array",
            items: {
              type: "object",
              properties: { c: { type: "string" } },
              required: ["c"],
            },
          },
        },
      },
    },
  };
  passes(deep, { a: { b: [{ c: "ok" }] } });
  fails(deep, { a: { b: [{ c: "ok" }, { c: 2 }] } }, "$.a.b[1].c", /must be string/);
  fails(deep, { a: { b: [{ c: "ok" }, {}] } }, "$.a.b[1]", /c is required/);
});

test("every problem carries its own path", () => {
  const schema: Schema = {
    type: "object",
    required: ["a"],
    properties: { a: { type: "string" } },
    additionalProperties: false,
  };
  const problems = validate(schema, { extra: true });
  assert.deepEqual(
    problems.map((p) => p.path).sort(),
    ["$", "$.extra"],
  );
});

test("format date-time refuses impossible calendar dates and times", () => {
  for (const v of ["2026-02-30T00:00:00Z", "2026-04-31T00:00:00Z", "2027-02-29T00:00:00Z", "2026-13-01T00:00:00Z", "2026-01-01T24:00:00Z"]) {
    fails({ type: "string", format: "date-time" }, v, "$", /date and time/);
  }
  passes({ type: "string", format: "date-time" }, "2028-02-29T23:59:59+01:00");
});

test("an unknown keyword anywhere in the schema is refused, even where the value has nothing there", () => {
  assert.throws(() => validate({ type: "object", properties: { a: { oneOf: [] } } }, {}), /schema keyword not supported: oneOf at \$\.a/);
  assert.throws(() => validate({ type: "array", items: { anyOf: [] } }, []), /schema keyword not supported: anyOf/);
});
