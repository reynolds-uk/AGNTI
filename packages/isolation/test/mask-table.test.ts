import test from "node:test";
import assert from "node:assert/strict";
import { maskCredentials } from "../src/mask.ts";

// Every secret-looking value is built at run time.
const urlCredA = "s3cr" + "tValueA";
const urlCredB = "p" + "a".repeat(9);
const bearerVal = "eyJ" + "a".repeat(20) + ".sig";
const basicVal = "dXNlcjpwYXNz" + "d29yZA==";
const jobKeyA = "agk" + "_" + "a".repeat(20);
const jobKeyB = "agk" + "_" + "Z".repeat(16) + "-_9";
const kvVal = "v".repeat(10);
const long40 = "L".repeat(40);
const short39 = "s".repeat(39);
const commitId = "a1b2c3d4".repeat(5);
const knownShort = "abcdefgh";
const knownLong = knownShort + "ijklmnop";
const knownOnly = ["hunt", "er2xyz"].join("");

const rows: [input: string, expected: string, known?: string[]][] = [
  // URL credentials
  [
    "https://alice:" + urlCredA + "@example.com/path",
    "https://***:***@example.com/path",
  ],
  [
    "postgres://svc:" + urlCredB + "@db.internal:5432/app",
    "postgres://***:***@db.internal:5432/app",
  ],
  // Bearer and Basic
  [
    "Authorization: Bearer " + bearerVal,
    "Authorization: Bearer ***",
  ],
  [
    "Basic " + basicVal,
    "Basic ***",
  ],
  // Our own job keys
  [
    "using " + jobKeyA,
    "using agk_***",
  ],
  [
    "AGNTI_JOB_KEY=" + jobKeyB,
    "AGNTI_JOB_KEY=agk_***",
  ],
  // Key and value (=, : and JSON)
  [
    "password=" + kvVal,
    "password=***",
  ],
  [
    "api_key: " + kvVal,
    "api_key: ***",
  ],
  [
    '{"password": "' + kvVal + '"}',
    '{"password": "***"}',
  ],
  // Long opaque strings, a 39-character string kept, and a commit id kept
  [
    long40,
    "***",
  ],
  [
    short39,
    short39,
  ],
  [
    "commit " + commitId,
    "commit " + commitId,
  ],
  // Known values first: the longer of two overlapping values is masked whole
  [
    "shown " + knownLong + " done",
    "shown *** done",
    [knownShort, knownLong],
  ],
  [
    "hint " + knownOnly,
    "hint ***",
    [knownOnly],
  ],
];

test("maskCredentials: every masking rule in one table", () => {
  for (const [input, expected, known] of rows) {
    assert.equal(maskCredentials(input, known), expected);
  }
});
