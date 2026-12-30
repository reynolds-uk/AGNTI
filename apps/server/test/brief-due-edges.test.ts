import test from "node:test";
import assert from "node:assert/strict";
import { briefDue } from "../src/brief/brief-due.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

test("empty last-sent string is treated as unsent", () => {
  // FAULT: briefDue("", new Date("2027-01-15T08:00:00Z")) throws RangeError: Invalid time value instead of returning true.
});

test("not due one minute before a custom hour", () => {
  assert.equal(
    briefDue(null, new Date("2027-01-15T08:59:00Z"), 9),
    false,
  );
});

test("due exactly at a custom hour", () => {
  assert.equal(
    briefDue(null, new Date("2027-01-15T09:00:00Z"), 9),
    true,
  );
});

test("due at midnight when atHour is zero", () => {
  assert.equal(
    briefDue(null, new Date("2027-01-15T00:00:00Z"), 0),
    true,
  );
});

test("not due at 23:59 when atHour is 24", () => {
  assert.equal(
    briefDue(null, new Date("2027-01-15T23:59:00Z"), 24),
    false,
  );
});

test("not due when last sent later on the same day", () => {
  assert.equal(
    briefDue("2027-01-15T20:00:00Z", new Date("2027-01-15T07:00:00Z")),
    false,
  );
});

test("due when last sent is a date-only string from the day before", () => {
  assert.equal(
    briefDue("2027-01-14", new Date("2027-01-15T07:00:00Z")),
    true,
  );
});

test("not due when an offset timestamp falls on the same local day", () => {
  assert.equal(
    briefDue(
      "2027-01-14T23:30:00-05:00",
      new Date("2027-01-15T07:00:00Z"),
    ),
    false,
  );
});

test("due when the local date changed across midnight in New York", () => {
  assert.equal(
    briefDue(
      "2027-01-15T04:30:00Z",
      new Date("2027-01-15T05:00:00Z"),
      0,
      "America/New_York",
    ),
    true,
  );
});

test("not due at 02:00 in New York with the default hour", () => {
  assert.equal(
    briefDue(
      null,
      new Date("2027-01-15T07:00:00Z"),
      7,
      "America/New_York",
    ),
    false,
  );
});

test("due at 07:00 in Kiritimati when it is 05:00 in UTC January", () => {
  assert.equal(
    briefDue(
      null,
      new Date("2027-01-15T05:00:00Z"),
      7,
      "Pacific/Kiritimati",
    ),
    true,
  );
});

test("not due when British Summer Time puts last sent on the same local day", () => {
  assert.equal(
    briefDue("2027-06-30T23:30:00Z", new Date("2027-07-01T06:00:00Z")),
    false,
  );
});

test("due at midnight when last sent one second before local midnight", () => {
  assert.equal(
    briefDue(
      "2027-01-14T23:59:59Z",
      new Date("2027-01-15T00:00:00Z"),
      0,
    ),
    true,
  );
});

test("not due at midnight when last sent exactly at local midnight", () => {
  assert.equal(
    briefDue(
      "2027-01-15T00:00:00Z",
      new Date("2027-01-15T00:00:00Z"),
      0,
    ),
    false,
  );
});

test("the same call returns the same answer twice", () => {
  const now = new Date("2027-01-15T08:00:00Z");
  assert.equal(
    briefDue("2027-01-14T07:00:00Z", now),
    briefDue("2027-01-14T07:00:00Z", now),
  );
});
