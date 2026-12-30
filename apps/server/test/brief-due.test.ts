import test from "node:test";
import assert from "node:assert/strict";
import { briefDue } from "../src/brief/brief-due.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

test("not due at 06:59 UK time", () => {
  assert.equal(briefDue(null, new Date("2027-01-15T06:59:00Z")), false);
});

test("due at 07:00 UK time", () => {
  assert.equal(briefDue(null, new Date("2027-01-15T07:00:00Z")), true);
});

test("not due at 09:00 when sent at 07:01 today", () => {
  assert.equal(
    briefDue("2027-01-15T07:01:00Z", new Date("2027-01-15T09:00:00Z")),
    false,
  );
});

test("due at 07:30 when last sent yesterday", () => {
  assert.equal(
    briefDue("2027-01-14T07:00:00Z", new Date("2027-01-15T07:30:00Z")),
    true,
  );
});

test("British Summer Time: 06:30 UTC is 07:30 UK on 1st July 2027, so due", () => {
  assert.equal(briefDue(null, new Date("2027-07-01T06:30:00Z")), true);
});

test("just after midnight UK is a new UK date but before 07:00, so not due", () => {
  assert.equal(
    briefDue("2027-06-30T12:00:00Z", new Date("2027-06-30T23:30:00Z")),
    false,
  );
});
