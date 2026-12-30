---
title: The record's tables
description: What each table holds, and what can never be deleted
sidebar:
  order: 3
---

The record is a SQLite database. Its tables in `TABLES` are made by migrations that are only ever appended: each runs once, in order, and `PRAGMA user_version` remembers how far a database has got. The feedback detail table `feedback_context` is made by the code when it is first needed, outside the migrations. This page lists every table in `TABLES` and `feedback_context`, then the migrations in order, then the rules the database itself enforces so no caller can get round them.

## Tables

### `projects`

A project is a place records and jobs can belong to.

| Column | Meaning |
|---|---|
| `id` | The project's number, given by the database. |
| `name` | The project's name, 1 to 200 characters, unique across projects. |
| `life` | Whether the project is `work` or `personal`. Defaults to `work`. |
| `created_at` | When the project was made. |

### `sources`

A source is where a record's words came from.

| Column | Meaning |
|---|---|
| `id` | The source's number, given by the database. |
| `kind` | One of `conversation`, `file`, `web`, `pack`, `job` or `person`. |
| `title` | The source's title, 1 to 500 characters. |
| `locator` | Where to find the source, if known. |
| `content_hash` | A hash of the source's content, absent or exactly 64 characters. |
| `source_date` | The source's own date, if known. |
| `imported_at` | When the source was imported. |

### `records`

A record is one fact, decision, commitment or note, with its origin and source. A record is never deleted; it is superseded.

| Column | Meaning |
|---|---|
| `id` | The record's number, given by the database. |
| `project_id` | The project the record belongs to, if any. |
| `kind` | One of `fact`, `decision`, `commitment` or `note`. |
| `text` | The record's words, 1 to 20000 characters. |
| `origin` | How the record came to be: `said`, `inferred` or `checked`. |
| `source_id` | The source the record came from. Required. |
| `passage` | The passage from the source, absent or 1 to 5000 characters. Required when `origin` is `checked`. |
| `event_date` | When the thing happened, if known. |
| `valid_from` | When the record starts to be true. |
| `valid_until` | When the record stops being true, if it does. |
| `last_checked` | When the record was last checked, if it ever was. |
| `imported_at` | When the record was imported. |
| `superseded_by` | The newer record that replaces this one, if any. |
| `confidential` | 0 or 1. Defaults to 0. |
| `retracted_at` | When the owner took the record back, if they did. Added by migration 2; a taken-back record is kept, marked, and left out of search. |

Correcting an item saves a new record and a new `sources` row: kind `conversation`, title `Corrected in AGNTI`, locator `record:<id>:corrected`, where `<id>` is the replaced item. The new record keeps the old `event_date` and `confidential`, may change `kind` between fact, decision and note, and may move to another existing project; the old record keeps its project. A move may not cross between a Work project and a Personal project; an item in no project may go to either. Superseding sets the old record's `superseded_by` and its `valid_until` to the new record's `valid_from`. A promise (`commitment`) is not corrected. Taking an item back sets `retracted_at` within the server's undo window.

The search table `records_fts` keeps the words of `records` searchable.

### `records_fts`

A full-text search table over `records`, using the `porter unicode61 remove_diacritics 2` tokenizer. Its content is taken from `records` and it is kept in step by a trigger on insert.

| Column | Meaning |
|---|---|
| `text` | The record's words, copied from `records`. |
| `passage` | The record's passage, copied from `records`. |

### `jobs`

A job is one piece of work, kept for good. A job is never deleted.

| Column | Meaning |
|---|---|
| `id` | The job's identifier, given when it is created. |
| `title` | The job's title. |
| `lane` | `research` or `build`. |
| `status` | One of `queued`, `running`, `needs-you`, `passed`, `failed`, `stopping` or `stopped`. |
| `project_id` | The project the job belongs to, if any. |
| `model` | The model the job uses, if known. |
| `budget_pence` | The job's budget in whole pence, 0 or more. |
| `spent_pence` | What the job has spent in whole pence, 0 or more. Defaults to 0. |
| `last_step` | The job's latest step, if any. |
| `verdict` | The job's outcome, if it has one. |
| `created_at` | When the job was made. |
| `started_at` | When the job started, if it did. |
| `ended_at` | When the job ended, if it did. |
| `ask` | What the job was asked to do. Added by migration 5. |
| `given_items` | The numbers of the record items the job was given to read, as a JSON list such as `[12,15]`, or empty when it was given none. Written when the job is made and never changed. Added by migration 11. |
| `reads_web` | 1 when the owner chose the web for the job to read, else 0. Written when the job is made and never changed. Added by migration 12. |
| `unpassed` | What a failed job wrote, at most 20,000 characters, else null. Written once. It is not an item: search, Chat and the exports never read it. Added by migration 13. |

A passed job that was given items, or the web, has its answer kept as a record of kind `note` and origin `inferred`, with a new `sources` row: kind `job`, title `Job: <the job's title>`, locator `job:<job id>` and the hash of the answer's text. See [Jobs](/build/jobs/).

### `approvals`

An approval is a spend that needs the owner's yes. It is answered once and never deleted.

| Column | Meaning |
|---|---|
| `id` | The approval's identifier, given when it is created. |
| `job_id` | The job the approval is for. Required. |
| `kind` | The approval's kind. The only allowed value is `spend`. |
| `amount_pence` | The amount in whole pence, above 0. |
| `reason` | Why the approval is asked for. |
| `state` | One of `waiting`, `approved`, `declined` or `expired`. |
| `created_at` | When the approval was made. |
| `expires_at` | When the approval expires. |
| `answered_at` | When the approval was answered, if it was. |
| `answered_how` | How the approval was answered, if it was. |

### `passkeys`

A passkey is a saved Face ID or Touch ID. The owner signs in with it and answers an approval with it. A passkey is retired, never deleted. The sign-in and approval routes use this table.

| Column | Meaning |
|---|---|
| `credential_id` | The passkey's identifier, given when it is created. |
| `public_key_jwk` | The passkey's public key, in JSON Web Key form. |
| `sign_count` | How many times the passkey has been used, 0 or more. |
| `name` | The passkey's name. |
| `created_at` | When the passkey was made. |
| `last_used_at` | When the passkey was last used, if it ever was. |
| `retired_at` | When the passkey was retired, if it was. |

### `feedback`

Feedback is a "this was wrong" note from the owner, kept in the record. A note is closed, never deleted.

| Column | Meaning |
|---|---|
| `id` | The feedback's number, given by the database. |
| `kind` | One of `answer`, `job` or `screen`. |
| `about` | What the feedback is about, if given, empty or up to 120 characters. |
| `note` | What the owner wrote, if given, empty or up to 500 characters. |
| `created_at` | When the feedback was made. |
| `closed_at` | When the feedback was closed, if it was. |

Feedback detail (`asked`, `answered` and `model`) is kept in `feedback_context`, made by `FeedbackStore` when first needed. It has `feedback_id` (the primary key, matching `feedback.id`), `asked`, `answered` and `model`. It is `STRICT` and is not in `TABLES` or the migrations.

### `schedules`

A schedule is a job that starts by itself. Its rule is written in plain words, such as `daily 06:30`, `weekdays 07:00` or `every 2h`. A schedule is ended, never deleted.

| Column | Meaning |
|---|---|
| `id` | The schedule's number, given by the database. |
| `title` | The schedule's title, 1 to 120 characters. |
| `lane` | `research` or `build`. |
| `ask` | What the job is asked to do, 1 to 4000 characters. |
| `budget_pence` | The job's budget in whole pence, 0 or more. |
| `rule` | The plain-words schedule, 1 to 40 characters. |
| `next_run_at` | When the job is next due to run. |
| `last_job_id` | The identifier of the last job started by the schedule, if any. |
| `paused` | Whether the schedule is paused: 0 or 1. Defaults to 0. |
| `created_at` | When the schedule was made. |
| `ended_at` | When the schedule was ended, if it was. |

### `job_steps`

A job's steps are the lines it reports as it works, kept oldest first. A step never changes and is never deleted.

| Column | Meaning |
|---|---|
| `id` | The step's number, given by the database. |
| `job_id` | The job the step belongs to. Required. |
| `at` | When the step was reported. |
| `line` | The step's line, 1 to 300 characters. |

### `settings`

A setting changed in the app, kept in the record. One row per setting that differs from its environment value or default; deleting the row puts the setting back to them.

| Column | Meaning |
|---|---|
| `name` | The setting's name, the table's key. |
| `value` | The value chosen in the app. Required. |
| `changed_at` | When the value was last changed. |

### `chats`

One row per conversation in Chat. Conversations stand in the record's file but are no part of what you know: they are not searched for an answer and are never a source. Unlike an item, a conversation may be deleted.

| Column | Meaning |
|---|---|
| `id` | The conversation's name between the app and the server, 1 to 64 characters. |
| `title` | Its first question, cut short, or the name you gave it. 1 to 120 characters. |
| `created_at` | When it began. |
| `last_at` | When a question was last asked in it. |

### `chat_turns`

One row per question in a conversation, with its answer. Deleting a conversation deletes its turns.

| Column | Meaning |
|---|---|
| `id` | The turn's number, given by the database and never used twice. |
| `chat_id` | The conversation it belongs to. Required. |
| `project_id` | The project it was asked inside, if one was chosen. |
| `asked` | The question, 1 to 100,000 characters. |
| `answer` | The answer, up to 400,000 characters. Empty until it is finished. |
| `state` | `writing`, `done`, `stopped` or `failed`. |
| `problem` | Why it failed, in plain words, up to 500 characters. |
| `ai`, `ai_name`, `ai_model` | Which AI answered, what it was called then, and its model. |
| `ai_notes` | 1 when that AI could read your notes, else 0. |
| `sources` | The notes it was shown: a list of each one's number in the answer and its item. The notes' words are not copied here. The word `web` stands here alone when the answer was looked up on the web, and `also:` with a turn's number when it is a second opinion on that turn. |
| `earlier` | The earlier turns of the conversation it was shown, by their number. |
| `used` | The numbers the answer cites. |
| `asked_at`, `ended_at` | When it was asked and when the answer ended. |

### `chat_files`

One row per picture or file that went with a question. Deleting the conversation deletes them.

| Column | Meaning |
|---|---|
| `turn_id`, `n` | The question it went with, and its place among that question's files. |
| `name` | What the file was called. |
| `type` | `text`, `image/jpeg`, `image/png` or `image/webp`. |
| `words` | The words of a file. Null for a picture. |
| `picture` | The picture, as the app made it smaller. Null for a file of words. |

### `project_briefs`

Where each project stands, as an AI last read it. One row for a project; the next one takes its place. It is a reading and no part of the record.

| Column | Meaning |
|---|---|
| `project_id` | The project. |
| `lines` | The lines, each with its part, its words, and the items and turns it rests on. A line goes when an item it rests on is replaced. |
| `ai`, `ai_name`, `ai_model` | Which AI wrote it. |
| `upto_item`, `upto_turn` | The newest item and turn there were then, to count what is new since. |
| `read_items`, `read_turns` | How many it was given to read. |
| `seen` | The items and turns it was given to read. When one of them is closed, nothing of the brief is shown and its lines are taken out. |
| `made_at` | When it was written. |

### `standing_jobs`

One row per standing job. What it wrote is a conversation in `chats`. Ending a job keeps its row.

| Column | Meaning |
|---|---|
| `title`, `ask` | Its name, and what it asks each time. |
| `project_id` | The project it is asked in. Null for none. |
| `web` | 1 when it looks on the web, and then it is given no notes. |
| `every`, `day`, `hour`, `minute` | When it runs, on the computer's own clock: `day`, `weekday`, `week` or `month`. `day` is 0 to 6 from Sunday for a week, and 1 to 28 for a month. |
| `ai`, `ai_name` | Which AI does it. |
| `chat_id` | Its conversation. |
| `next_run_at` | When it runs next. Null until a run has worked. |
| `paused`, `created_at`, `ended_at` | Whether it is paused, when it was made, and when it was ended. |
| `last_turn`, `seen_turn`, `last_at`, `problem` | The last answer, the last one that was opened, when it last ran, and why that did not work. |

## Migrations in order

1. Creates `projects`, `sources` and `records`, the `records_current` index, the `records_fts` search table and its insert trigger, and the triggers that stop records and sources being deleted, stop a saved record's fixed fields being edited and let a record be superseded only once. The `records` table itself requires a passage for a `checked` record.
2. Adds `retracted_at` to `records` and a trigger that lets a record be retracted only once.
3. Creates `jobs` and a trigger that stops jobs being deleted.
4. Creates `approvals`, a trigger that stops approvals being deleted and a trigger that stops an answered approval changing.
5. Adds `ask` to `jobs`.
6. Creates `passkeys` and a trigger that stops passkeys being deleted.
7. Creates `feedback` and a trigger that stops feedback being deleted.
8. Creates `schedules` and a trigger that stops schedules being deleted.
9. Creates `job_steps`, the `job_steps_by_job` index, and triggers that stop steps being deleted and stop steps changing.
10. Creates `settings` for values changed in the app.
11. Adds `given_items` to `jobs` and a trigger that stops it changing.
12. Adds `reads_web` to `jobs`, 0 for every job already there, and a trigger that stops it changing.
13. Adds `unpassed` to `jobs`, null for every job already there, and a trigger that stops it being rewritten once written; it may be cleared.
14. Creates `chats` and `chat_turns`, with the `chats_by_last` and `chat_turns_by_chat` indexes. Deleting a conversation deletes its turns.
15. Creates `chat_files`. Deleting a turn deletes its files.
16. Creates `project_briefs`.
17. Creates `standing_jobs`.

## Rules the database itself enforces

### Refused deletes

- Deleting a record is refused: "records are never deleted: supersede instead".
- Deleting a source is refused: "sources are never deleted".
- Deleting a job is refused: "jobs are never deleted".
- Deleting an approval is refused: "approvals are never deleted".
- Deleting a passkey is refused: "passkeys are never deleted: retire instead".
- Deleting feedback is refused: "feedback is never deleted: close it instead".
- Deleting a schedule is refused: "schedules are never deleted: end them instead".
- Deleting a job step is refused: "job steps are never deleted".

### Refused edits

- Changing any of a record's `project_id`, `kind`, `text`, `origin`, `source_id`, `passage`, `event_date`, `valid_from`, `imported_at` or `confidential` is refused: "a saved record does not change: supersede instead".
- Changing `superseded_by` on a record that is already superseded is refused: "this record is already superseded".
- Changing `retracted_at` on a record that is already retracted is refused: "this record is already taken back".
- Changing any column of an approval whose state is not `waiting` is refused: "an answered approval does not change".
- Changing any column of a job step is refused: "job steps never change".
- Changing a job's `given_items` is refused: "what a job was given does not change".
- Changing a job's `reads_web` is refused: "what a job may read does not change".
- Rewriting a job's `unpassed` once it is written is refused, though it may be cleared: "what a failed job wrote does not change".

### Checks

- `projects.name` must be 1 to 200 characters and unique.
- `projects.life` must be `work` or `personal`.
- `sources.kind` must be `conversation`, `file`, `web`, `pack`, `job` or `person`.
- `sources.title` must be 1 to 500 characters.
- `sources.content_hash` must be absent or exactly 64 characters.
- `records.kind` must be `fact`, `decision`, `commitment` or `note`.
- `records.text` must be 1 to 20000 characters.
- `records.origin` must be `said`, `inferred` or `checked`.
- `records.passage` must be absent or 1 to 5000 characters.
- A record with `origin` `checked` must have a passage.
- A record cannot be superseded by itself.
- `records.confidential` must be 0 or 1.
- `jobs.lane` must be `research` or `build`.
- `jobs.status` must be one of `queued`, `running`, `needs-you`, `passed`, `failed`, `stopping` or `stopped`.
- `jobs.budget_pence` must be 0 or more.
- `jobs.spent_pence` must be 0 or more.
- `jobs.given_items` must be absent or 3 to 200 characters.
- `jobs.reads_web` must be 0 or 1.
- `jobs.unpassed` must be null or 1 to 20,000 characters.
- `approvals.kind` must be `spend`.
- `approvals.amount_pence` must be above 0.
- `approvals.state` must be one of `waiting`, `approved`, `declined` or `expired`.
- `passkeys.sign_count` must be 0 or more.
- `feedback.kind` must be `answer`, `job` or `screen`.
- `feedback.about` must be absent or up to 120 characters.
- `feedback.note` must be absent or up to 500 characters.
- `schedules.title` must be 1 to 120 characters.
- `schedules.lane` must be `research` or `build`.
- `schedules.ask` must be 1 to 4000 characters.
- `schedules.budget_pence` must be 0 or more.
- `schedules.rule` must be 1 to 40 characters.
- `schedules.paused` must be 0 or 1.
- `job_steps.line` must be 1 to 300 characters.
- `chats.title` must be 1 to 120 characters.
- `chat_turns.asked` must be 1 to 100,000 characters and `chat_turns.answer` up to 400,000.
- `chat_turns.state` must be `writing`, `done`, `stopped` or `failed`.
- `chat_turns.problem` must be null or 1 to 500 characters, and `chat_turns.ai_notes` 0 or 1.
- `chat_files` holds either words or a picture in a row, never both, and at most 20 rows for a question.
- `settings.name` is unique and `settings.value` and `settings.changed_at` are required.

Every table except `records_fts`, which is virtual, is `STRICT`.

## Where this is in the code

- `apps/server/src/record/schema.ts`
- `apps/server/src/record/record.ts`
- `apps/server/src/record/correct-item.ts`
- `apps/server/src/record/feedback.ts`
- `apps/server/src/jobs/schedules.ts`
- `apps/server/src/jobs/steps.ts`

*Checked against the code on the 29th of December 2026.*
