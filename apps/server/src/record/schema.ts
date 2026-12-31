// The record's tables. Each migration runs once, in order; PRAGMA user_version
// remembers how far a database has got. Migrations are only ever appended.
//
// Rules the database itself enforces, so no caller can get round them:
//   - a record is never deleted; it is superseded
//   - a record's words, origin and source never change after it is saved
//   - a record can be superseded once, by a newer record
//   - "checked" means there is a passage from the source to show for it

export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE projects (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 200),
    life        TEXT NOT NULL DEFAULT 'work' CHECK (life IN ('work', 'personal')),
    created_at  TEXT NOT NULL
  ) STRICT;

  CREATE TABLE sources (
    id            INTEGER PRIMARY KEY,
    kind          TEXT NOT NULL CHECK (kind IN ('conversation', 'file', 'web', 'pack', 'job', 'person')),
    title         TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 500),
    locator       TEXT,
    content_hash  TEXT CHECK (content_hash IS NULL OR length(content_hash) = 64),
    source_date   TEXT,
    imported_at   TEXT NOT NULL
  ) STRICT;

  CREATE TABLE records (
    id             INTEGER PRIMARY KEY,
    project_id     INTEGER REFERENCES projects(id),
    kind           TEXT NOT NULL CHECK (kind IN ('fact', 'decision', 'commitment', 'note')),
    text           TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 20000),
    origin         TEXT NOT NULL CHECK (origin IN ('said', 'inferred', 'checked')),
    source_id      INTEGER NOT NULL REFERENCES sources(id),
    passage        TEXT CHECK (passage IS NULL OR length(passage) BETWEEN 1 AND 5000),
    event_date     TEXT,
    valid_from     TEXT NOT NULL,
    valid_until    TEXT,
    last_checked   TEXT,
    imported_at    TEXT NOT NULL,
    superseded_by  INTEGER REFERENCES records(id),
    confidential   INTEGER NOT NULL DEFAULT 0 CHECK (confidential IN (0, 1)),
    CHECK (origin <> 'checked' OR passage IS NOT NULL),
    CHECK (superseded_by IS NULL OR superseded_by <> id)
  ) STRICT;

  CREATE INDEX records_current ON records (project_id, kind) WHERE superseded_by IS NULL;

  CREATE VIRTUAL TABLE records_fts USING fts5 (
    text, passage,
    content = 'records', content_rowid = 'id',
    tokenize = 'porter unicode61 remove_diacritics 2'
  );

  CREATE TRIGGER records_fts_insert AFTER INSERT ON records BEGIN
    INSERT INTO records_fts (rowid, text, passage) VALUES (new.id, new.text, new.passage);
  END;

  CREATE TRIGGER records_never_deleted BEFORE DELETE ON records BEGIN
    SELECT RAISE(ABORT, 'records are never deleted: supersede instead');
  END;

  CREATE TRIGGER records_words_fixed BEFORE UPDATE OF
    project_id, kind, text, origin, source_id, passage, event_date, valid_from, imported_at, confidential
  ON records BEGIN
    SELECT RAISE(ABORT, 'a saved record does not change: supersede instead');
  END;

  CREATE TRIGGER records_supersede_once BEFORE UPDATE OF superseded_by ON records
  WHEN old.superseded_by IS NOT NULL BEGIN
    SELECT RAISE(ABORT, 'this record is already superseded');
  END;

  CREATE TRIGGER sources_never_deleted BEFORE DELETE ON sources BEGIN
    SELECT RAISE(ABORT, 'sources are never deleted');
  END;
  `,
  // 2: Undo. What the owner says is saved at once; for a short time it can be taken back.
  // A taken-back item is kept, marked, and left out of search. Nothing is deleted.
  `
  ALTER TABLE records ADD COLUMN retracted_at TEXT;

  CREATE TRIGGER records_retract_once BEFORE UPDATE OF retracted_at ON records
  WHEN old.retracted_at IS NOT NULL BEGIN
    SELECT RAISE(ABORT, 'this record is already taken back');
  END;
  `,
  // 3: Jobs. One row per job; the record keeps its progress and outcome.
  // A job is never deleted.
  `
  CREATE TABLE jobs (
    id            TEXT PRIMARY KEY,
    title         TEXT NOT NULL,
    lane          TEXT NOT NULL CHECK (lane IN ('research', 'build')),
    status        TEXT NOT NULL CHECK (status IN ('queued', 'running', 'needs-you', 'passed', 'failed', 'stopping', 'stopped')),
    project_id    INTEGER REFERENCES projects(id),
    model         TEXT,
    budget_pence  INTEGER NOT NULL CHECK (budget_pence >= 0),
    spent_pence   INTEGER NOT NULL DEFAULT 0 CHECK (spent_pence >= 0),
    last_step     TEXT,
    verdict       TEXT,
    created_at    TEXT NOT NULL,
    started_at    TEXT,
    ended_at      TEXT
  ) STRICT;

  CREATE TRIGGER jobs_never_deleted BEFORE DELETE ON jobs BEGIN
    SELECT RAISE(ABORT, 'jobs are never deleted');
  END;
  `,
  // 4: Approvals. A spend that needs the owner's yes is a row; it is answered once and never deleted.
  `
  CREATE TABLE approvals (
    id            TEXT PRIMARY KEY,
    job_id        TEXT NOT NULL REFERENCES jobs(id),
    kind          TEXT NOT NULL CHECK (kind = 'spend'),
    amount_pence  INTEGER NOT NULL CHECK (amount_pence > 0),
    reason        TEXT NOT NULL,
    state         TEXT NOT NULL CHECK (state IN ('waiting', 'approved', 'declined', 'expired')),
    created_at    TEXT NOT NULL,
    expires_at    TEXT NOT NULL,
    answered_at   TEXT,
    answered_how  TEXT
  ) STRICT;

  CREATE TRIGGER approvals_never_deleted BEFORE DELETE ON approvals BEGIN
    SELECT RAISE(ABORT, 'approvals are never deleted');
  END;

  CREATE TRIGGER approvals_answered_fixed BEFORE UPDATE ON approvals
  WHEN old.state <> 'waiting' BEGIN
    SELECT RAISE(ABORT, 'an answered approval does not change');
  END;
  `,
  // 5: A job keeps what it was asked to do.
  `
  ALTER TABLE jobs ADD COLUMN ask TEXT;
  `,
  // 6: Passkeys. One row per passkey; a passkey is retired, never deleted.
  `
  CREATE TABLE passkeys (
    credential_id  TEXT PRIMARY KEY,
    public_key_jwk TEXT NOT NULL,
    sign_count     INTEGER NOT NULL CHECK (sign_count >= 0),
    name           TEXT NOT NULL,
    created_at     TEXT NOT NULL,
    last_used_at   TEXT,
    retired_at     TEXT
  ) STRICT;

  CREATE TRIGGER passkeys_never_deleted BEFORE DELETE ON passkeys BEGIN
    SELECT RAISE(ABORT, 'passkeys are never deleted: retire instead');
  END;
  `,
  // 7: Feedback. "This was wrong" from the owner, kept in the record; a note is closed, never deleted.
  `
  CREATE TABLE feedback (
    id          INTEGER PRIMARY KEY,
    kind        TEXT NOT NULL CHECK (kind IN ('answer', 'job', 'screen')),
    about       TEXT CHECK (about IS NULL OR length(about) BETWEEN 0 AND 120),
    note        TEXT CHECK (note IS NULL OR length(note) BETWEEN 0 AND 500),
    created_at  TEXT NOT NULL,
    closed_at   TEXT
  ) STRICT;

  CREATE TRIGGER feedback_never_deleted BEFORE DELETE ON feedback BEGIN
    SELECT RAISE(ABORT, 'feedback is never deleted: close it instead');
  END;
  `,
  // 8: Schedules. Jobs that start by themselves; a schedule is ended, never deleted.
  `
  CREATE TABLE schedules (
    id            INTEGER PRIMARY KEY,
    title         TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
    lane          TEXT NOT NULL CHECK (lane IN ('research', 'build')),
    ask           TEXT NOT NULL CHECK (length(ask) BETWEEN 1 AND 4000),
    budget_pence  INTEGER NOT NULL CHECK (budget_pence >= 0),
    rule          TEXT NOT NULL CHECK (length(rule) BETWEEN 1 AND 40),
    next_run_at   TEXT NOT NULL,
    last_job_id   TEXT,
    paused        INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1)),
    created_at    TEXT NOT NULL,
    ended_at      TEXT
  ) STRICT;

  CREATE TRIGGER schedules_never_deleted BEFORE DELETE ON schedules BEGIN
    SELECT RAISE(ABORT, 'schedules are never deleted: end them instead');
  END;
  `,
  // 9: Job steps. Every line a job reports is kept; steps never change and are never deleted.
  `
  CREATE TABLE job_steps (
    id       INTEGER PRIMARY KEY,
    job_id   TEXT NOT NULL REFERENCES jobs(id),
    at       TEXT NOT NULL,
    line     TEXT NOT NULL CHECK (length(line) BETWEEN 1 AND 300)
  ) STRICT;
  CREATE INDEX job_steps_by_job ON job_steps (job_id, id);
  CREATE TRIGGER job_steps_never_deleted BEFORE DELETE ON job_steps BEGIN
    SELECT RAISE(ABORT, 'job steps are never deleted');
  END;
  CREATE TRIGGER job_steps_never_changed BEFORE UPDATE ON job_steps BEGIN
    SELECT RAISE(ABORT, 'job steps never change');
  END;
  `,
  // 10: Settings changed in the app. One row per setting that differs from the
  // environment file and default; deleting a row puts the setting back to them.
  `
  CREATE TABLE settings (
    name        TEXT PRIMARY KEY,
    value       TEXT NOT NULL,
    changed_at  TEXT NOT NULL
  ) STRICT;
  `,
  // 11: What a job was given. A research job may be given items from the record to read. The list of
  // their numbers is written once, when the job is made, and never changes afterwards, so the record
  // always says what the owner chose to send.
  `
  ALTER TABLE jobs ADD COLUMN given_items TEXT
    CHECK (given_items IS NULL OR length(given_items) BETWEEN 3 AND 200);

  CREATE TRIGGER jobs_given_fixed BEFORE UPDATE OF given_items ON jobs BEGIN
    SELECT RAISE(ABORT, 'what a job was given does not change');
  END;
  `,
  // 12: Whether the owner chose the web for a job to read. Written once, like the items above. A job made
  // before this says 0: its question is never sent to a public search because of a choice nobody made.
  `
  ALTER TABLE jobs ADD COLUMN reads_web INTEGER NOT NULL DEFAULT 0 CHECK (reads_web IN (0, 1));

  CREATE TRIGGER jobs_web_fixed BEFORE UPDATE OF reads_web ON jobs BEGIN
    SELECT RAISE(ABORT, 'what a job may read does not change');
  END;
  `,
  // 13: What a failed job wrote. It did not pass its check, so it is no item of the record: it is not searched, not
  // given to Chat and not exported as a note. It stands on the job alone, for the owner to read beside the reason. It may be taken away, and never
  // rewritten.
  `
  ALTER TABLE jobs ADD COLUMN unpassed TEXT CHECK (unpassed IS NULL OR length(unpassed) BETWEEN 1 AND 20000);

  CREATE TRIGGER jobs_unpassed_once BEFORE UPDATE OF unpassed ON jobs WHEN OLD.unpassed IS NOT NULL AND NEW.unpassed IS NOT NULL BEGIN
    SELECT RAISE(ABORT, 'what a failed job wrote does not change');
  END;
  `,
  // 14: Conversations in Chat. They stand beside the record and are no part of it: they are not searched for an answer, not
  // shown to other apps and never a source. Unlike an item, a conversation may be deleted, and its turns go with it.
  `
  CREATE TABLE chats (
    id          TEXT PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 64),
    title       TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
    created_at  TEXT NOT NULL,
    last_at     TEXT NOT NULL
  ) STRICT;

  CREATE INDEX chats_by_last ON chats (last_at);

  CREATE TABLE chat_turns (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id     TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    project_id  INTEGER REFERENCES projects(id),
    asked       TEXT NOT NULL CHECK (length(asked) BETWEEN 1 AND 100000),
    answer      TEXT NOT NULL DEFAULT '' CHECK (length(answer) <= 400000),
    state       TEXT NOT NULL CHECK (state IN ('writing', 'done', 'stopped', 'failed')),
    problem     TEXT CHECK (problem IS NULL OR length(problem) BETWEEN 1 AND 500),
    ai          TEXT NOT NULL,
    ai_name     TEXT NOT NULL,
    ai_model    TEXT,
    ai_notes    INTEGER NOT NULL CHECK (ai_notes IN (0, 1)),
    sources     TEXT NOT NULL DEFAULT '[]',
    earlier     TEXT NOT NULL DEFAULT '[]',
    used        TEXT NOT NULL DEFAULT '[]',
    asked_at    TEXT NOT NULL,
    ended_at    TEXT
  ) STRICT;

  CREATE INDEX chat_turns_by_chat ON chat_turns (chat_id, id);
  `,
  // 15: what goes with a question in Chat: a file's words, or a picture. It is deleted with its question.
  `
  CREATE TABLE chat_files (
    turn_id     INTEGER NOT NULL REFERENCES chat_turns(id) ON DELETE CASCADE,
    n           INTEGER NOT NULL CHECK (n BETWEEN 1 AND 20),
    name        TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 400),
    type        TEXT NOT NULL CHECK (type IN ('text', 'image/jpeg', 'image/png', 'image/webp')),
    words       TEXT CHECK (words IS NULL OR length(words) <= 1000000),
    picture     BLOB CHECK (picture IS NULL OR length(picture) <= 10000000),
    CHECK ((type = 'text') = (words IS NOT NULL) AND (type = 'text') = (picture IS NULL)),
    PRIMARY KEY (turn_id, n)
  ) STRICT;
  `,
  // 16: where each project stands, as an AI last read it from the owner's notes and conversations. It is a reading and not a
  // record: each line names what it rests on, there is one for a project, and the next one takes its place.
  `
  CREATE TABLE project_briefs (
    project_id  INTEGER PRIMARY KEY REFERENCES projects(id),
    lines       TEXT NOT NULL CHECK (length(lines) BETWEEN 2 AND 200000),
    ai          TEXT NOT NULL,
    ai_name     TEXT NOT NULL,
    ai_model    TEXT,
    upto_item   INTEGER NOT NULL,
    upto_turn   INTEGER NOT NULL,
    read_items  INTEGER NOT NULL,
    read_turns  INTEGER NOT NULL,
    seen        TEXT NOT NULL CHECK (length(seen) BETWEEN 2 AND 400000),
    made_at     TEXT NOT NULL
  ) STRICT;
  `,
  // 17: standing jobs: something the owner has asked for again and again, at a time they set. The answers are a conversation.
  `
  CREATE TABLE standing_jobs (
    id          INTEGER PRIMARY KEY,
    title       TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    ask         TEXT NOT NULL CHECK (length(ask) BETWEEN 1 AND 60000),
    project_id  INTEGER REFERENCES projects(id),
    web         INTEGER NOT NULL CHECK (web IN (0, 1)),
    every       TEXT NOT NULL CHECK (every IN ('day', 'weekday', 'week', 'month')),
    day         INTEGER CHECK ((every = 'week' AND day BETWEEN 0 AND 6) OR (every = 'month' AND day BETWEEN 1 AND 28) OR (every IN ('day', 'weekday') AND day IS NULL)),
    hour        INTEGER NOT NULL CHECK (hour BETWEEN 0 AND 23),
    minute      INTEGER NOT NULL CHECK (minute BETWEEN 0 AND 59),
    ai          TEXT NOT NULL,
    ai_name     TEXT NOT NULL,
    chat_id     TEXT NOT NULL,
    next_run_at TEXT,
    paused      INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1)),
    created_at  TEXT NOT NULL,
    ended_at    TEXT,
    last_turn   INTEGER,
    seen_turn   INTEGER,
    last_at     TEXT,
    problem     TEXT
  ) STRICT;
  `,
  // 18: one that is done once, at a time the owner sets. `every` is then 'day', and only the first of its times counts.
  `ALTER TABLE standing_jobs ADD COLUMN once INTEGER NOT NULL DEFAULT 0 CHECK (once IN (0, 1));`,
  // 19: recordings of meetings, and of what the owner said: the words, and what came of it. The sound is a file beside the
  // record while it is there, and is in no backup. What the owner keeps of one becomes items like any other.
  `
  CREATE TABLE recordings (
    id           TEXT PRIMARY KEY CHECK (length(id) = 22),
    title        TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    project_id   INTEGER REFERENCES projects(id),
    confidential INTEGER NOT NULL CHECK (confidential IN (0, 1)),
    language     TEXT NOT NULL CHECK (length(language) BETWEEN 2 AND 8),
    write_up     INTEGER NOT NULL CHECK (write_up IN (0, 1)),
    begun_at     TEXT NOT NULL,
    ended_at     TEXT,
    finished     INTEGER NOT NULL DEFAULT 0 CHECK (finished IN (0, 1)),
    seconds      REAL NOT NULL DEFAULT 0 CHECK (seconds >= 0),
    heard_at     TEXT,
    paragraphs   TEXT NOT NULL DEFAULT '[]' CHECK (length(paragraphs) BETWEEN 2 AND 8000000),
    outcomes     TEXT NOT NULL DEFAULT '[]' CHECK (length(outcomes) BETWEEN 2 AND 400000),
    ai           TEXT,
    ai_name      TEXT,
    wrote_at     TEXT,
    seen_at      TEXT,
    sound_until  TEXT,
    problem      TEXT
  ) STRICT;
  `,
];

/**
 * Ways to look things up quickly, which only a big record needs. They change nothing of what is kept, so they are no step
 * in the shape of the record: a version from before them opens it as it always did.
 */
export const LOOKUPS = `
  CREATE INDEX IF NOT EXISTS records_by_project ON records (project_id, id);
  CREATE INDEX IF NOT EXISTS records_by_source ON records (source_id);
  CREATE INDEX IF NOT EXISTS chat_turns_by_project ON chat_turns (project_id, id);
`;

/** Tables this order adds, counted against the build plan's budget, which was raised to seventeen for recordings. */
export const TABLES = ["projects", "sources", "records", "records_fts", "jobs", "approvals", "passkeys", "feedback", "schedules", "job_steps", "settings", "chats", "chat_turns", "chat_files", "project_briefs", "standing_jobs", "recordings"] as const;
