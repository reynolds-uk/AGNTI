// A2: the server shell. One Node process that serves the built app and the record,
// behind a session sign-in. No packages: node:http only.
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse, Server } from "node:http";
import { performance } from "node:perf_hooks";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { readFileSync, writeFileSync, chmodSync, existsSync, mkdirSync, statSync, realpathSync } from "node:fs";
import { join, resolve, extname, sep, relative } from "node:path";
import { RecordStore } from "../record/record.ts";
import { NightlyBackup, lastNightly } from "../record/nightly.ts";
import { DiskCopy } from "../record/disk-copy.ts";
import type { Disk } from "../record/disk-copy.ts";
import { Downloads } from "../record/download.ts";
import { dbWords, fromDb } from "../record/db-words.ts";
import { keepBeforeChange } from "../record/keep-before-change.ts";
import { SavedOnce } from "../record/saved-once.ts";
import type { Kind } from "../record/record.ts";
import { firstDayFacts } from "./first-day.ts";
import { CORRECT_KIND_WORDS, CORRECT_NO_UNDO, correctItem, replacesAnother } from "../record/correct-item.ts";
import { buildContext } from "../record/context.ts";
import { handleChat, createChatState, keptFor, localAnswerer } from "../chat/route.ts";
import { across } from "../brief/across.ts";
import { BriefKeeper } from "../brief/keeper.ts";
import { StandingStore } from "../standing/store.ts";
import { StandingRunner, told as standingTold } from "../standing/runner.ts";
import { standingRoute } from "../standing/routes.ts";
import type { StandingRouteDeps } from "../standing/routes.ts";
import { BuildStore } from "../building/store.ts";
import { BuildRunner } from "../building/runner.ts";
import { buildingNews, buildingRoute, mayBuild } from "../building/routes.ts";
import type { BuildingDeps } from "../building/routes.ts";
import { WorkLine } from "../work/line.ts";
import { workRoute } from "../work/routes.ts";
import type { WorkDeps } from "../work/routes.ts";
import { CodeHost } from "../building/adapters/code-host.ts";
import { CodeReader } from "../building/to-read.ts";
import { connected, costsNothingMore, howPaid, lastFailed, webAis } from "../ais/answerer.ts";
import { CalendarStore, MOST_CALENDARS } from "../calendar/store.ts";
import { CalendarReader } from "../calendar/reader.ts";
import { calendarRoute } from "../calendar/routes.ts";
import { eventPicked, toldTo } from "../calendar/told.ts";
import { REAL_NET } from "../calendar/fetch.ts";
import type { Net } from "../calendar/fetch.ts";
import { MailStore } from "../mail/store.ts";
import { MailReader } from "../mail/reader.ts";
import { mailRoute } from "../mail/routes.ts";
import { calendarOf } from "../mail/adapters/providers.ts";
import { mailPicked, mailToldTo } from "../mail/told.ts";
import { pickedRoute } from "../chat/picked.ts";
import { closedProjects, dayOf } from "../chat/whole-picture.ts";
import { LocalSpeech } from "../recordings/adapters/speech.ts";
import type { SpeechPart } from "../recordings/adapters/speech.ts";
import { Listener } from "../recordings/listener.ts";
import { RecordingDesk, fullDay } from "../recordings/routes.ts";
import { RECORDED } from "../chat/second.ts";
import { RecordingStore } from "../recordings/store.ts";
import { recordingPicked } from "../recordings/writer.ts";
import type { MailNet } from "../mail/net.ts";
import { chatRoute, questionLimit, wordsLimit } from "../chat/routes.ts";
import { answerSource } from "../chat/keep.ts";
import { Conversations } from "../chat/conversations.ts";
import { modelListSettings, noModelsWords } from "../chat/settings.ts";
import { chatSuggestions } from "../chat/suggestions.ts";
import { clearModelListCache, listModels } from "../model/list.ts";
import { JobStore } from "../jobs/jobs.ts";
import type { JobFilter } from "../jobs/jobs.ts";
import { ApprovalStore } from "../jobs/approvals.ts";
import { StepStore } from "../jobs/steps.ts";
import { ScheduleStore } from "../jobs/schedules.ts";
import { runDue } from "../jobs/scheduler.ts";
import { FeedbackStore } from "../record/feedback.ts";
import { readItem } from "../record/read-item.ts";
import { checkRecord } from "../record/integrity.ts";
import { Challenges } from "../auth/challenges.ts";
import { PasskeyStore } from "../auth/passkeys.ts";
import { JOB_NOT_WAITING, answerWithPasskey, approvalOptions, register, registrationOptions } from "./passkey-routes.ts";
import type { PasskeyDeps } from "./passkey-routes.ts";
import { readToken } from "../jobs/link.ts";
import type { LinkSettings } from "../jobs/link.ts";
import { SILENT_MS, tick } from "../jobs/runner.ts";
import { Dispatch } from "../jobs/dispatch.ts";
import { redirectPrompt } from "../../../../packages/engines/src/redirect.ts";
import { expireDue } from "../jobs/expire.ts";
import { dispatchFor, runnerJobs } from "../jobs/runner-adapter.ts";
import { parseRules } from "../../../../packages/shared/src/model-rules.ts";
import type { Rule } from "../../../../packages/shared/src/model-rules.ts";
import { CREDENTIAL_ID } from "../auth/passkey.ts";
import { MAX_SESSIONS, SessionFile } from "./sessions.ts";
import { DeviceCode, PasskeySignIn, SESSION_MS, Tries, renewed } from "./sign-in.ts";
import { RequestCounts } from "./request-counts.ts";
import { BRING_IN_MAX_BODY, BRING_IN_TOO_LARGE, bringInNotes, checkNotes } from "../packs/bring-in.ts";
import { lookAtNotes, placeNotes, subjects } from "../packs/sort-notes.ts";
import { emptiedBySample, holdsSample, loadSample, packsInUse, takeOutSample } from "../packs/sample.ts";
import { addressWay, noticeByAll, pushSettings } from "../notify/push.ts";
import type { NoticeWay } from "../notify/push.ts";
import { Phones } from "../notify/phones.ts";
import { notifyRoute } from "../notify/routes.ts";
import { TEST_NOTICE_WORDS, sendTestNotice } from "../notify/test-notice.ts";
import { workApprovalAddress, workJobAddress } from "../../../web/src/work-focus-model.ts";
import { jobDetail, startRoute } from "./job-routes.ts";
import { activitySince } from "../attention/activity.ts";
import { markPromiseDone, movePromiseDue, promiseBriefBody, promiseTodayBody } from "../record/promise-actions.ts";
import type { Brief } from "../brief/morning.ts";
import { briefNoticeDue, briefNoticeStart, briefNoticeStep } from "../brief/brief-notice.ts";
import { addSchedule, endSchedule, listSchedules, pauseSchedule } from "./schedule-routes.ts";
import { PackedFiles } from "./packed.ts";
import { readRules, rulesBody } from "./rules-routes.ts";
import { workersBody } from "./profiles-routes.ts";
import { readFactoryStatus } from "../factory/status.ts";
import { createFactoriesWatch } from "../factory/watch-all.ts";
import { hasFactoryChange, readFactoryChange } from "../factory/changes.ts";
import { listMarks, markFor, setMark } from "../factory/marks.ts";
import { factoryPlaces, factorySummary, listFactories } from "../factory/places.ts";
import type { FactoryPick } from "../factory/places.ts";
import { noticeDecision } from "../notify/notice-rules.ts";
import {
  holdTask,
  listTasks,
  queueTask,
  releaseTask,
} from "../factory/inbox.ts";
import { settingByName } from "../settings/registry.ts";
import {
  SettingsStore,
  activateSettingsDb,
  checkSettingValue,
  deactivateSettingsDb,
  effectiveSetting,
  settingWithStore,
  settingsWithChoices,
  settingsWithStore,
  withChoices,
} from "../settings/store.ts";
import { buildStatus } from "../settings/status.ts";
import { buildParts } from "../settings/parts.ts";
import { runningParts } from "../settings/running.ts";
import { diagnosticsSummary } from "../settings/diagnostics.ts";
import { projectName, recordText, searchQuery, contextWords, projectFilter, kindsFilter, SEARCH_SHOWN, hasWords } from "./input-limits.ts";
import { projectPage } from "../record/project-page.ts";
import { monthSpend } from "../record/spend.ts";
import { reservedThisMonth } from "../jobs/start.ts";
import { monthKey } from "../jobs/money.ts";
import { Meter, MOST_LIMIT_PENCE } from "../ais/meter.ts";
import { UseBook } from "../ais/use.ts";
import { ProofBook } from "../ais/proof.ts";
import { CompareBook, compareRoute } from "../ais/compare.ts";
import { useRoute } from "../ais/use-routes.ts";
import { PlansNow, plansRoute } from "../ais/plans-now.ts";
import { TELL_IDS } from "../ais/adapters/routes-names.ts";
import { createMcpMeter, originAllowed } from "../mcp/gate.ts";
import { OFFERS, OtherApps } from "../mcp/own.ts";
import type { McpOffers } from "../mcp/tools.ts";
import { handleMcp } from "../mcp/protocol.ts";
import { AiStore, LOCAL_ID } from "../ais/store.ts";
import { DoorClient } from "../ais/door-client.ts";
import { PlanFactBook } from "../ais/adapters/plan-facts.ts";
import { fromHere } from "../setup-line.ts";
import { LocalModels } from "../ais/adapters/local-models.ts";
import { aiRoute, chooseAnswerer } from "../ais/routes.ts";
import type { AiDeps } from "../ais/routes.ts";
import { zoneHere } from "../../../../packages/shared/src/day.ts";

type PushNotice = "approval" | "job-finished" | "job-failed" | "brief" | "factory-idle" | "factory-needs-you";

export interface ServerOptions {
  /** Where the database and the sign-in code live. Must be outside any repository. */
  dataDir: string;
  /** The built web app (apps/web/dist). Optional: the API works without it. */
  staticDir?: string;
  /** How the set-up is started in Terminal. Said on the sign-in page of this computer alone. */
  setupLine?: string | null;
  host?: string;
  port?: number;
  /** Seconds after saving during which Undo works. */
  undoSeconds?: number;
  /** True when served over HTTPS (A5): cookies get the Secure flag. */
  secure?: boolean;
  /**
   * Exact origins allowed to make changes, besides the server's own address. Needed behind an HTTPS proxy
   * that rewrites Host (A5): the phone's page comes from https://<machine address>, the server sees Host 127.0.0.1.
   */
  allowedOrigins?: string[];
  /** Relying party id for Face ID approvals. Defaults to the first allowed origin's host name, else localhost. */
  rpId?: string;
  now?: () => string;
  /** When given, the runner ticks against the Workshop helper at this link. */
  link?: LinkSettings | null;
  /** When given, notices go to this sender instead of AGNTI_PUSH_URL and the devices (used by tests). */
  push?: { send: (what: PushNotice, open?: string) => void | Promise<unknown> };
  /** Path to a model rules file. Optional: a missing or bad file leaves rules off. */
  rulesFile?: string | null;
  /** Folder of worker profiles, one JSON file each. Optional: unset leaves workers off. */
  workersDir?: string | null;
  /** Path to the factory status file, read on each request. Optional: unset leaves it off. */
  factoryFile?: string | null;
  /** Folder for task files queued for the factory. Optional: unset comes from AGNTI_FACTORY_INBOX. */
  factoryInbox?: string | null;
  /** Folder of waiting changes, one `<task>.diff` each, read only. Optional: unset comes from AGNTI_FACTORY_CHANGES. */
  factoryChanges?: string | null;
  /** Folder that holds one folder for each further factory. Optional: unset comes from AGNTI_FACTORIES. */
  factories?: string | null;
  /** T88-02: the three AGNTI_MCP settings, for tests. Optional: unset comes from the environment. */
  mcpEnv?: Record<string, string | undefined>;
  /** The other disks of this computer, for tests. */
  disks?: () => Disk[];
  /** Where the code host answers, for tests. Optional: unset is its real address. */
  codeHostApi?: string;
  /** How a calendar's address is looked up and fetched, for tests. Optional: unset is the real network. */
  calendarNet?: Net;
  /** How the push service of a device is looked up and reached, for tests. Optional: unset is the real network. */
  noticeNet?: Net;
  /** How a mail server is looked up and reached, for tests. Optional: unset is the real network. */
  mailNet?: MailNet;
  /** What turns speech into words, for tests. */
  speech?: SpeechPart;
  /** Where newer facts about the companies' plans are looked for once a day. Without it, nowhere. */
  factsFrom?: string;
  /** The companies' programs are asked how they stand as AGNTI starts, so that Your AIs opens at once. */
  lookAhead?: boolean;
  /** The two settings of the AI door, for tests. Optional: unset comes from the environment. */
  aiEnv?: Record<string, string | undefined>;
  /** Release name shown in the account sheet. Optional: unset or a wrong form leaves it unknown. */
  release?: string | null;
  /** Milliseconds between checks for due schedules. Default 60000. */
  scheduleEveryMs?: number;
  /** Milliseconds between readings of the factory status for phone notices. Default 60000. */
  factoryWatchEveryMs?: number;
  /** The hour of the morning, on this machine's clock, from which the brief's notice goes out. Default 7. */
  briefNoticeHour?: number;
}

/** Each allowed origin must be exactly an https origin: scheme, host, optional port; nothing else. */
export function checkOrigins(origins: string[]): string[] {
  return origins.map((o) => {
    let u: URL;
    try { u = new URL(o); } catch { throw new Error(`allowed origin is not a URL: ${o}`); }
    if (u.protocol !== "https:" || u.origin !== o) throw new Error(`allowed origin must be exactly https://host[:port], got: ${o}`);
    return o;
  });
}

/** The sign-in a request came with has ended since. */
class SignedOut extends Error {}

/** What was sent could not be read. Its words are for the person. */
class Unreadable extends Error {}

export interface Running {
  server: Server;
  url: string;
  store: RecordStore;
  /** The in-memory pulse of finished requests; kept for tests and never content. */
  requestCounts: RequestCounts;
  /** Expires any due spend approvals now and returns the ids that expired. */
  expireNow(): string[];
  /** Reads the factory status once and sends any phone notice that is due. Returns the kinds sent. */
  factoryTick(): string[];
  /** Sends the morning brief's phone notice if it is due at this minute. Returns whether it was sent. */
  briefTick(): boolean;
  close(): Promise<void>;
}

const SESSION_COOKIE = "agnti_session";
/** What System and Today read. Asked for in another way, they say so. */
const ONLY_READ = new Set(["/api/system", "/api/system/diagnostics", "/api/system/requests", "/api/about", "/api/activity"]);
/** The whole value and nothing after it: a cookie that only begins like ours is not ours. */
const SESSION_IN_COOKIE = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([A-Za-z0-9_-]{20,})(?=\\s*(?:;|$))`);
const NOT_SAVED = "Signed out for now, but it could not be written down, so it may come back after a restart. Check the data folder.";
const MAX_BODY = 64 * 1024;
// A question, the words of its files in any language, and six pictures.
const CHAT_MAX_BODY = 10 * 1024 * 1024;
const KINDS = new Set(["fact", "decision", "commitment", "note"]);
/** The most current items a project panel loads at once. */
const PROJECT_ITEMS_LIMIT = 200;

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml",
  ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json",
  ".txt": "text/plain; charset=utf-8",
};

const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; " +
    "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
};

/** The folder as it really is, with every link followed; the end of a path that is not there yet is left out. */
function realFolder(dir: string): string {
  let at = resolve(dir);
  for (;;) {
    try {
      return realpathSync(at);
    } catch {
      const up = resolve(at, "..");
      if (up === at) return at;
      at = up;
    }
  }
}

/**
 * Refuses a data folder inside a git working copy, so the record never lands in a repository.
 * The folder is judged as written and as it really is, so a link that leads into one is refused too.
 */
export function assertOutsideRepository(dir: string): void {
  for (const start of new Set([resolve(dir), realFolder(dir)])) {
    let at = start;
    for (;;) {
      if (existsSync(join(at, ".git"))) throw new Error(`the data folder must be outside any repository: ${dir} is inside ${at}`);
      const up = resolve(at, "..");
      if (up === at) break;
      at = up;
    }
  }
}

const sha = (s: string) => createHash("sha256").update(s).digest();

function parseTimeLimit(raw: string | null, fallback: number): number {
  if (raw === null || !/^\d+$/.test(raw.trim())) return fallback;
  const value = Number(raw.trim());
  return Number.isSafeInteger(value) && value >= 60 && value <= 7200 ? value : fallback;
}

/** So long that nobody can guess it, however often they try. */
const UNGUESSABLE = 16;

function readSignInCode(dataDir: string): { hash: Buffer; long: boolean } {
  const file = join(dataDir, "sign-in-code.txt");
  const code = (): string => readFileSync(file, "utf8").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  // A file with no letter or digit in it is no code: nobody could ever sign in with it.
  if (!existsSync(file) || code() === "") {
    // Long enough not to guess; grouped so it is easy to type on a phone.
    const raw = randomBytes(15).toString("base64url").toUpperCase().replace(/[^A-Z0-9]/g, "X").slice(0, 20);
    writeFileSync(file, `${raw.match(/.{1,5}/g)!.join("-")}\n`, { mode: 0o600 });
    chmodSync(file, 0o600);
  }
  return { hash: sha(code()), long: code().length >= UNGUESSABLE };
}

export function startServer(opts: ServerOptions): Promise<Running> {
  const dataDir = resolve(opts.dataDir);
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  assertOutsideRepository(dataDir);
  const now = opts.now ?? (() => new Date().toISOString());
  const startedAt = now();
  const kept = keepBeforeChange(join(dataDir, "record.sqlite"));
  if (kept !== null) console.log(`This version stores your record in a new way. It was copied first, to ${kept} in your data folder.`);
  const store = new RecordStore({ path: join(dataDir, "record.sqlite"), now });
  activateSettingsDb(store.db);
  const settingsStore = new SettingsStore(store.db, now);
  const jobs = new JobStore(store.db, now);
  const approvals = new ApprovalStore(store.db, now);
  const steps = new StepStore(store.db, now);
  const schedules = new ScheduleStore(store.db, now);
  const feedback = new FeedbackStore(store.db, now);
  const challenges = new Challenges();
  const passkeys = new PasskeyStore(store.db, now);
  // W7: read chat settings once, when the server starts; app changes refresh them.
  const chat = createChatState(process.env);
  chat.kept = new Conversations(store, now);
  new StandingStore(store.db, () => new Date(now())).cut();
  chat.kept.closeUnfinished();
  const refreshChat = (): void => {
    const fresh = createChatState(process.env);
    chat.settings = fresh.settings;
    chat.offReason = fresh.offReason;
  };
  // The AIs the owner has connected. Their keys are in files of their own beside the record.
  const aiStore = new AiStore(dataDir);
  if (aiStore.damaged) console.error("the list of AIs cannot be read: ais/ais.json in the data folder");
  const meter = new Meter(dataDir, () => new Date(now()), () => {
    const today = new Date(now());
    return Math.max(monthSpend(store.db, today).monthPence, reservedThisMonth(store.db, monthKey(today)));
  }, () => aiStore.damaged || aiStore.get().keyed.some((k) => k.price !== null && (k.price.in > 0 || k.price.out > 0)));
  if (meter.damaged) console.error("what was spent cannot be read: ais/spent.json in the data folder");
  const use = new UseBook(dataDir, () => new Date(now()));
  const proof = new ProofBook(dataDir, () => new Date(now()), (by, byItself) => use.counted(by, byItself ? "jobs" : "you"));
  const facts = new PlanFactBook(dataDir, () => new Date(now()));
  // Keys go by the company whose plan they are of.
  proof.rules = (id) => facts.forbids(aiStore.get().keyed.find((k) => k.id === id)?.company ?? id);
  const door = new DoorClient(opts.aiEnv ?? process.env);
  const aiDeps: AiDeps = {
    facts, use, store: aiStore, meter, door, now, proof, named: (id) => namedAi(id), log: (line) => console.log(line),
    ownModel: () => ({ settings: chat.settings, offReason: chat.offReason }),
    onThis: new LocalModels({
      chosen: () => chat.settings?.model ?? null, program: (what) => door.modelProgram(what),
      server: () => modelListSettings(process.env),
      choose: (model) => { clearModelListCache(); settingsStore.set("AGNTI_MODEL", model); console.log("setting changed: AGNTI_MODEL"); refreshChat(); },
    }),
  };
  const plans = new PlansNow(dataDir, aiDeps.door, () => new Date(now()), () => connected(aiStore.get(), namedAi).some((a) => TELL_IDS.includes(a.id)));
  use.plan = (ai) => plans.may(ai);
  const calendars = new CalendarStore(dataDir);
  if (calendars.damaged) console.error("the list of calendars cannot be read: calendars/calendars.json in the data folder");
  const calendarReader = new CalendarReader({ store: calendars, net: opts.calendarNet, now: () => new Date(now()),
    login: (id) => { const box = mail.get(id), password = mail.how(id).refused ? null : mail.password(id), place = box === null ? null : calendarOf(box.host, box.address); return box === null || password === null || place === null ? null : { user: box.address, password, ends: place.ends }; } });
  chat.calendar = (outside, at) => toldTo(calendars, outside, at);
  const mail = new MailStore(dataDir);
  if (mail.damaged) console.error("the list of mailboxes cannot be read: mail/mailboxes.json in the data folder");
  const mailReader = new MailReader({ store: mail, net: opts.mailNet, now: () => new Date(now()) });
  chat.mail = (outside, at) => mailToldTo(mail, outside, at);
  const copying = { dataDir, now: () => new Date(now()), busy: () => chat.running.size > 0 || chat.standing !== undefined };
  const nightly = new NightlyBackup(copying), disk = new DiskCopy({ ...copying, disks: opts.disks });
  const recordings = new RecordingStore(store.db, dataDir, () => new Date(now()));
  chat.recorded = (loose) => (loose ? [] : recordings.open().map((id) => `${RECORDED}${id}`));
  chat.picked = (p, by, at) => (p.kind === "mail" ? mailPicked(mail, p.id, by, at, dayOf) : p.kind === "recording" ? recordingPicked((id) => recordings.get(id), p, by, (iso) => fullDay(new Date(iso))) : eventPicked(calendars, p.id, by, at));
  const keeper = new BriefKeeper({ use, plans, proof, store, calendars: (outside, loose) => [...toldTo(calendars, outside, new Date(now()))?.ids ?? [], ...(loose ? null : mailToldTo(mail, outside, new Date(now())))?.ids ?? [], ...chat.recorded!(loose)], kept: () => keptFor(chat, store), chosen: () => (aiStore.damaged ? damagedAis : chooseAnswerer(aiStore, aiDeps.door, meter, chat.settings, chat.offReason)), fallback: () => localAnswerer(chat), now: () => new Date(now()), onPlan: (id) => costsNothingMore(aiDeps.door, id, aiStore) });
  const damagedAis = { ok: false as const, id: "", name: "", reason: "The list of your AIs cannot be read. Look at Your AIs." };
  const namedAi = (id: string): ReturnType<typeof chooseAnswerer> => (aiStore.damaged ? damagedAis : chooseAnswerer(aiStore, aiDeps.door, meter, chat.settings, chat.offReason, id));
  /** The month: what the jobs spent and what the AIs that are paid by use cost, against the one figure. */
  const spendView = (): Record<string, unknown> => {
    const month = monthSpend(store.db, new Date(now()));
    const named = new Map(aiStore.get().keyed.map((k) => [k.id, k.name]));
    return { ...month, monthPence: month.monthPence + meter.spentPence(), ceilingPence: meter.limitPence, ais: meter.byAi().map((a) => ({ name: named.get(a.id) ?? "An AI you took away", pence: a.pence })) };
  };
  // What waits its turn, and whether the owner paused everything.
  const line = new WorkLine(dataDir);
  const standingJobs = new StandingStore(store.db, () => new Date(now()));
  const standing = new StandingRunner({
    line, store, chat, use, proof, plans, others: () => connected(aiStore.get(), namedAi), jobs: standingJobs, named: namedAi, paid: (id) => howPaid(aiDeps.door, id, aiStore),
    tell: (went, job) => notify(went === "ready" ? "job-finished" : "job-failed", `/chat/${job.chatId}`),
  });
  chat.standingWords = (chatId, question) => { const job = standingJobs.inChat(chatId); return job !== null && job.ask === question ? standingTold(job) : undefined; };
  const builds = new BuildStore(dataDir);
  if (builds.damaged) console.error("the list of projects' code cannot be read: building/code.json in the data folder");
  const codeHost = new CodeHost(() => builds.key(), { api: opts.codeHostApi });
  const codeReader = new CodeReader(builds, codeHost);
  chat.code = (projectId) => codeReader.of(projectId);
  const builder = new BuildRunner({ line, may: (c) => mayBuild({ door: aiDeps.door, ais: aiStore }, c.ai), use, builds, host: codeHost, door: aiDeps.door, now, tell: (went, c) => notify(went === "ready" ? "job-finished" : "job-failed", `/build/${c.id}`) });
  // What the owner asks in Chat is counted, and never held back.
  const asked = (c: ReturnType<typeof chooseAnswerer>): ReturnType<typeof chooseAnswerer> => (c.ok ? { ok: true, answerer: use.counted(c.answerer, "you") } : c);
  chat.named = (id) => asked(namedAi(id));
  chat.atLimit = (id) => use.rest(id) !== null || plans.shut(id);
  // The one that the owner's rules put first is taken first, and the local one last: it is the smallest.
  chat.next = async (than, tried, letters) => {
    if (aiStore.damaged) return null;
    const first = plans.first(), rank = (id: string): number => (id === first ? 0 : id === LOCAL_ID ? 2 : 1);
    for (const a of connected(aiStore.get(), namedAi).sort((x, y) => rank(x.id) - rank(y.id))) {
      if (tried.has(a.id) || (than.notes && !a.notes) || chat.atLimit!(a.id) || letters > questionLimit(a.id) || lastFailed(aiStore.get(), a.id)) continue;
      // A model on this computer has room for one question.
      if (!a.outside && [...chat.busy.values()].some((b) => b.here)) continue;
      if (!(await costsNothingMore(aiDeps.door, a.id, aiStore).catch(() => false))) continue;
      if (!plans.takeOver) return { offer: a.id === LOCAL_ID ? "The local AI" : a.name };
      return { by: use.counted(than.notes ? a : { ...a, notes: false }, "you") };
    }
    return null;
  };
  chat.ready = (chatId) => notify("job-finished", `/chat/${chatId}`);
  const compares = new CompareBook(dataDir, { proof, now: () => new Date(now()), named: (id, model) => asked(aiStore.damaged ? damagedAis : chooseAnswerer(aiStore, aiDeps.door, meter, chat.settings, chat.offReason, id, model)) });
  chat.pick = () => aiStore.damaged
    ? { ok: false, id: "", name: "", reason: "The list of your AIs cannot be read, so Chat does not know which one you chose. Look under Your AIs in System." }
    : asked(chooseAnswerer(aiStore, aiDeps.door, meter, chat.settings, chat.offReason));
  const modelChoices = async (): Promise<string[]> => {
    const settings = modelListSettings(process.env);
    if (settings === null) return [];
    try {
      return await listModels(settings);
    } catch {
      return [];
    }
  };
  if (line.held !== null) keeper.hold(true);
  const listener: Listener = new Listener({
    store: recordings, speech: opts.speech ?? new LocalSpeech(dataDir), now: () => new Date(now()), heard: (id) => desk.heard(id), log: (words) => console.error(words),
    // The project's name and the others', which are what is said most.
    hints: (id) => { const of = recordings.get(id)?.projectId, all = store.listProjects(); return [...all.filter((p) => p.id === of), ...all.filter((p) => p.id !== of)].slice(0, 40).map((p) => p.name).join(", "); },
  });
  const desk: RecordingDesk = new RecordingDesk({
    store, recordings, speech: listener.speech, listener, now: () => new Date(now()), dataDir, held: () => line.held !== null, log: (words) => console.error(words),
    chosen: () => (aiStore.damaged ? damagedAis : chooseAnswerer(aiStore, aiDeps.door, meter, chat.settings, chat.offReason)), fallback: () => namedAi(LOCAL_ID), counted: (by) => use.counted(by, "you"),
    tell: (went, id) => notify(went === "ready" ? "job-finished" : "job-failed", `/recordings/${id}`),
  });
  const buildingDeps: BuildingDeps = { store, builds, runner: builder, host: codeHost, ais: aiStore, door: aiDeps.door, line, now };
  const standingDeps: StandingRouteDeps = { store, jobs: standingJobs, runner: standing, ais: aiStore, named: namedAi, chat };
  const workDeps: WorkDeps = {
    line, store, chat, now: () => new Date(now()), builds, builder, standingJobs, standing, compares, keeper, jobs, schedules, recordings: desk, linked: () => linkDispatch !== null,
    building: (path, body) => buildingRoute(buildingDeps, "POST", path, async () => body), standingDo: (path) => standingRoute(standingDeps, "POST", path, async () => ({})),
  };
  // Read the model rules once at start. A missing or bad file leaves rules off.
  const rulesFile = opts.rulesFile ?? null;
  let rules: Rule[] | undefined;
  if (rulesFile !== null) {
    try {
      // Read by the same rule as the account sheet, so the two never disagree about this file.
      const text = readRules(rulesFile);
      if (text === null) throw new Error("the rules file is over 16 KB");
      const parsed = parseRules(text);
      if (parsed.ok) rules = parsed.rules;
      else console.error(`model rules off: ${parsed.errors.join("; ")}`);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      console.error(`model rules off: ${reason}`);
    }
  }
  // T14-24: read push settings once, when the server starts. A bad setting keeps push off.
  let pushConfig: { url: string } | null = null;
  try {
    pushConfig = pushSettings(process.env);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    console.error(`push off: ${reason}`);
  }
  const noticeNet = opts.noticeNet ?? REAL_NET;
  const phones = new Phones(dataDir, (session) => (sessions.get(session) ?? 0) > Date.now(), noticeNet);
  // A brief that comes in the afternoon is no use. Everything else waits a day for a phone that is switched off.
  const phonesWay: NoticeWay = async (title, open) => (await phones.send(title, open)).sent > 0;
  const suppliedPush = opts.push?.send ?? null;
  /** Asked each time: a device is turned on and off while the server runs. */
  const noticesOn = (): boolean => suppliedPush !== null || pushConfig !== null || phones.count() > 0;
  const pushSend = (what: PushNotice, open?: string): unknown => {
    if (suppliedPush !== null) return suppliedPush(what, open);
    const address = pushConfig === null ? null : addressWay(pushConfig, fetch);
    return noticeByAll([...(address === null ? [] : [address]), phonesWay], what, {}, open);
  };
  const notify = (what: PushNotice, open?: string, lost?: () => void): void => {
    try {
      if (!noticesOn()) return;
      const pending = pushSend(what, open);
      if (pending && typeof (pending as Promise<unknown>).then === "function") {
        void Promise.resolve(pending).then((sent) => { if (sent === false) lost?.(); }, () => lost?.());
      }
    } catch {
      // A failed notice never holds up or fails the action that sent it.
    }
  };
  const rawRelease = opts.release !== undefined ? opts.release : (process.env.AGNTI_RELEASE ?? null);
  const release = typeof rawRelease === "string" && /^[A-Za-z0-9._-]{1,40}$/.test(rawRelease) ? rawRelease : null;
  const { hash: codeHash, long: codeIsLong } = readSignInCode(dataDir);
  // A new sign-in code ends every session made with the old one.
  const sessionFile = new SessionFile(join(dataDir, "sessions.json"), () => Date.now(), sha(codeHash.toString("hex")).toString("hex"));
  const sessions = sessionFile.load(); // sha256(token) hex -> expiry ms
  // A code is changed when somebody else may have seen it, and they may have added a passkey of their own.
  // One whose id could never be taken away on the screen is not kept either.
  const retired = passkeys.active().filter((p) => sessionFile.codeChanged || !CREDENTIAL_ID.test(p.credentialId));
  for (const p of retired) passkeys.retire(p.credentialId);
  if (sessionFile.codeChanged && retired.length > 0) {
    console.log("The sign-in code was changed, or the file with the sign-ins (sessions.json) is missing or damaged. To be safe, every device has to sign in with the code again, and Face ID or Touch ID must be set up again on each.");
  }
  // Written at once, so that it carries the mark of today's code, and nothing the code has ended can come back. It comes
  // after the passkeys, so that a start which is cut short here takes them away the next time.
  sessionFile.save(sessions);
  const codeTries = new Tries(5);
  const deviceCode = new DeviceCode(() => Date.now());
  const undoSeconds = opts.undoSeconds ?? 300;
  const savedOnce = new SavedOnce();
  const downloads = new Downloads(dataDir);
  let staticRoot: string | null = null;
  if (opts.staticDir) {
    try {
      if (statSync(opts.staticDir).isDirectory()) staticRoot = realpathSync(opts.staticDir);
    } catch {
      staticRoot = null;
    }
  }
  let conversationSource: number | null = null;
  let linkTimer: ReturnType<typeof setInterval> | undefined;
  let approvalTimer: ReturnType<typeof setInterval> | undefined;
  let scheduleTimer: ReturnType<typeof setInterval> | undefined;
  let factoryTimer: ReturnType<typeof setInterval> | undefined;
  let briefTimer: ReturnType<typeof setInterval> | undefined;
  let keeperTimer: ReturnType<typeof setInterval> | undefined;
  let nightlyTimer: ReturnType<typeof setInterval> | undefined;
  let standingTimer: ReturnType<typeof setInterval> | undefined;
  let calendarTimer: ReturnType<typeof setInterval> | undefined;
  let factsTimer: ReturnType<typeof setInterval> | undefined;
  let mailTimer: ReturnType<typeof setInterval> | undefined;
  let recordingTimer: ReturnType<typeof setInterval> | undefined;
  // T81-01: the day the morning brief's notice was last dealt with; set when the server starts.
  let briefNoticeDay: string | null = null;
  // T70-01: the status file of the first factory, whichever setting names it; null when there is none.
  const firstFactoryFile = (): string | null => {
    const pick = factoryPlaces(opts, null);
    return pick.ok ? pick.places.file : null;
  };
  let linkInFlight: Promise<void> | null = null;
  let linkStopping = false;
  let scheduleStopping = false;
  let linkDispatch: Dispatch | null = null;
  let lastTestNoticeAt: number | null = null;

  /**
   * What AGNTI does by itself, again and again. A time that goes wrong, as while another program holds the record, is let go,
   * and the next one comes as always. Without this it would end AGNTI, and every answer being written with it.
   */
  const safely = (what: string, run: () => void): (() => void) => () => {
    try { run(); } catch (e) { console.error(`${what}, and is tried again: ${dbWords(e)?.error ?? (e instanceof Error ? e.message : "not known why")}`); }
  };

  const nowMillis = (): number => {
    const value = Date.parse(now());
    return Number.isFinite(value) ? value : Date.now();
  };

  const requestCounts = new RequestCounts(startedAt);

  const expireNow = (): string[] => {
    const expired = expireDue(store.db, jobs, now());
    if (expired.length > 0) console.log(`approvals expired: ${expired.length}`);
    return expired;
  };

  const runSchedules = (): void => {
    if (scheduleStopping || line.held !== null) return;
    try {
      const result = runDue({ schedules, jobs, approvals }, new Date(now()), Math.max(0, meter.limitPence - meter.spentPence()));
      for (const line of result.errors) console.error(`schedule: ${line}`);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      console.error(`schedule: ${reason}`);
    }
  };

  const startLink = (link: LinkSettings): void => {
    let dispatch: Dispatch;
    try {
      const token = readToken(link.helperTokenPath);
      dispatch = new Dispatch({ baseUrl: link.baseUrl, token });
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      console.error(`helper link off: ${reason}`);
      return;
    }
    linkDispatch = dispatch;
    const patience = { since: new Map<string, number>(), ms: SILENT_MS, now: () => performance.now() };
    const runTick = (): void => {
      if (linkStopping || linkInFlight) return;
      linkInFlight = (async () => {
        try {
          const jobsForLink = runnerJobs(jobs, store);
          const linkJobs = {
            ...jobsForLink,
            finish(id: string, status: "passed" | "failed" | "stopped", verdict: string | null) {
              jobsForLink.finish(id, status, verdict);
              if (status === "passed") notify("job-finished", workJobAddress(id));
              else if (status === "failed") notify("job-failed", workJobAddress(id));
            },
          };
          const lines = await tick(
            linkJobs,
            dispatch,
            (job) => {
              return dispatchFor(jobs, store, job.id, {
                adapter: link.adapter,
                adapterVersion: link.adapterVersion,
                models: link.models,
                rules,
                timeLimitSeconds: parseTimeLimit(
                  effectiveSetting("AGNTI_JOB_TIME_LIMIT_S", store.db, process.env, String(link.timeLimitSeconds)),
                  link.timeLimitSeconds,
                ),
                now: new Date(now()),
              });
            },
            // While everything is paused no more are sent. Those that were go on, and are still listened to.
            line.held === null ? link.maxRunning : 0,
            patience,
          );
          for (const line of lines) console.log(`link: ${line}`);
        } catch (e) {
          const reason = e instanceof Error ? e.message : String(e);
          console.error(`link: tick failed: ${reason}`);
        } finally {
          linkInFlight = null;
        }
      })();
    };
    linkTimer = setInterval(runTick, link.everyMs);
  };

  const send = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
    const data = typeof body === "string" ? body : JSON.stringify(body);
    res.writeHead(status, {
      ...SECURITY_HEADERS,
      "Content-Type": typeof body === "string" ? "text/plain; charset=utf-8" : "application/json",
      "Cache-Control": "no-store",
      ...headers,
    });
    res.end(data);
  };

  const sessionIdOf = (req: IncomingMessage): string | null => {
    const cookie = req.headers.cookie ?? "";
    const m = cookie.match(SESSION_IN_COOKIE);
    if (!m) return null;
    const key = sha(m[1]).toString("hex");
    const exp = sessions.get(key);
    if (!exp || exp <= Date.now()) { sessions.delete(key); return null; }
    return key;
  };

  const sessionOf = (req: IncomingMessage): boolean => sessionIdOf(req) !== null;

  const sessionCookie = (token: string): string =>
    `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${opts.secure ? "; Secure" : ""}`;

  /** Signs a device in, and gives the cookie that says so. */
  const newSession = (req: IncomingMessage): string => {
    // Signing in again on one device is still one device.
    const before = sessionIdOf(req);
    if (before !== null) sessions.delete(before);
    const token = randomBytes(32).toString("base64url");
    sessions.set(sha(token).toString("hex"), Date.now() + SESSION_MS);
    // And its notices stay on.
    if (before !== null) phones.moved(before, sha(token).toString("hex"));
    // One device too many ends the sign-in that has been left alone the longest, here and in the file.
    while (sessions.size > MAX_SESSIONS) sessions.delete([...sessions].reduce((a, b) => (b[1] < a[1] ? b : a))[0]);
    sessionFile.save(sessions);
    return sessionCookie(token);
  };

  /** A device in use stays signed in: its day is pushed on, once a day, on the disk and in the browser. */
  const keepSignedIn = (req: IncomingMessage, res: ServerResponse): void => {
    const key = sessionIdOf(req);
    const next = key === null ? null : renewed(sessions.get(key)!, Date.now());
    if (key === null || next === null) return;
    sessions.set(key, next);
    sessionFile.save(sessions);
    const m = (req.headers.cookie ?? "").match(SESSION_IN_COOKIE);
    if (m) res.setHeader("Set-Cookie", sessionCookie(m[1]!));
  };

  const origins = checkOrigins(opts.allowedOrigins ?? []);
  const allowed = new Set(origins);
  const firstOrigin = origins[0];
  const rpId = opts.rpId ?? (firstOrigin ? new URL(firstOrigin).hostname : "localhost");
  // Where no address was set, AGNTI is opened on this computer itself, and Touch ID works there by the name localhost. A browser
  // takes no address of numbers for it. The port is known once it listens, so this one is added there.
  const passkeyOrigins = [...origins];
  const passkeyDeps: PasskeyDeps = { challenges, passkeys, approvals, jobs, rpId, origins: passkeyOrigins, now: nowMillis };
  const passkeySignIn = new PasskeySignIn({ passkeys, rpId, origins: passkeyOrigins });

  // A request that changes something must come from this app: same origin, and the app's own header.
  const sameOrigin = (req: IncomingMessage): boolean => {
    if (req.headers["x-agnti"] !== "1") return false;
    const origin = req.headers.origin;
    if (!origin) return true; // same-origin fetches may omit it; the custom header still forces a preflight elsewhere
    if (allowed.has(origin)) return true;
    try { return new URL(origin).host === req.headers.host; } catch { return false; }
  };

  // Only the expected fields are accepted on a body; returns an error reason or null.
  const onlyKeys = (body: Record<string, unknown>, allowed: readonly string[]): string | null => {
    const ok = new Set(allowed);
    for (const key of Object.keys(body)) if (!ok.has(key)) return "unexpected field";
    return null;
  };

  /** Requests let in because they were signed in. One whose sign-in ends while its body is still coming is let in no further. */
  const signedInAtFirst = new WeakSet<IncomingMessage>();

  const readJson = async (req: IncomingMessage, maxBytes = MAX_BODY): Promise<Record<string, unknown>> => {
    const body = await readBody(req, maxBytes);
    if (signedInAtFirst.has(req) && !sessionOf(req)) throw new SignedOut();
    return body;
  };

  const readBody = (req: IncomingMessage, maxBytes: number): Promise<Record<string, unknown>> => new Promise((ok, fail) => {
    const type = String(req.headers["content-type"] ?? "").trim();
    const isJson = /^application\/json(?:\s*;|$)/i.test(type);
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size <= maxBytes) chunks.push(c); // past the limit: read and drop the rest, then refuse
    });
    req.on("end", () => {
      if (size > maxBytes) return fail(new Unreadable("too large"));
      if ((size > 0 || type.length > 0) && !isJson) return fail(new Unreadable("send JSON"));
      let v: unknown;
      try {
        v = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      } catch {
        return fail(new Unreadable("send JSON"));
      }
      if (v === null || typeof v !== "object" || Array.isArray(v)) {
        return fail(new Unreadable("send a JSON object"));
      }
      ok(v as Record<string, unknown>);
    });
    req.on("error", fail);
  });

  /** Sound, as bytes and as nothing else. A page of another site cannot send this kind without being asked first, and is refused. */
  const readSound = (req: IncomingMessage, maxBytes: number): Promise<Uint8Array> => new Promise((ok, fail) => {
    const right = /^application\/octet-stream$/i.test(String(req.headers["content-type"] ?? "").trim());
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => { size += c.length; if (right && size <= maxBytes) chunks.push(c); });
    req.on("end", () => (!right ? fail(new Unreadable("send sound")) : size > maxBytes ? fail(new Unreadable("too large")) : ok(Buffer.concat(chunks))));
    req.on("error", fail);
  });

  const conversation = () => {
    if (conversationSource === null) {
      conversationSource = store.addSource({ kind: "conversation", title: "Said in AGNTI", locator: "app" });
    }
    return conversationSource;
  };

  const isPageAddress = (path: string): boolean => {
    const rel = path.replace(/^\/+/, "");
    if (rel === "") return true;
    if (rel === "assets" || rel.startsWith("assets/")) return false;
    const last = rel.split("/").pop() ?? "";
    return !last.includes(".");
  };

  const packed = new PackedFiles();
  const serveStatic = (req: IncomingMessage, res: ServerResponse, rawPath: string) => {
    if (!staticRoot) return send(res, 404, "The app is not built. Run: npm run build:web");
    if (!rawPath.startsWith("/") || rawPath.startsWith("//")) return send(res, 404, "Not found");
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawPath);
    } catch {
      return send(res, 404, "Not found");
    }
    if (
      !decoded.startsWith("/") || decoded.startsWith("//") || decoded.includes("\\") ||
      decoded.includes("\0") || /[\x00-\x1f\x7f]/.test(decoded) ||
      decoded.split("/").some((part) => part === ".." || part === ".")
    ) {
      return send(res, 404, "Not found");
    }
    let file = resolve(staticRoot, "." + decoded);
    if (file !== staticRoot && !file.startsWith(staticRoot + sep)) return send(res, 404, "Not found");
    let real: string;
    try {
      const exists = existsSync(file);
      if (exists && statSync(file).isDirectory()) {
        const index = join(file, "index.html");
        if (!existsSync(index)) return send(res, 404, "Not found");
        file = index;
      } else if (!exists) {
        if (!isPageAddress(decoded)) return send(res, 404, "Not found");
        file = join(staticRoot, "index.html");
        if (!existsSync(file)) return send(res, 404, "Not found");
      }
      real = realpathSync(file);
      if (statSync(real).isDirectory()) return send(res, 404, "Not found");
    } catch {
      return send(res, 404, "Not found");
    }
    if (real !== staticRoot && !real.startsWith(staticRoot + sep)) return send(res, 404, "Not found");
    const rel = relative(staticRoot, real).split(sep).join("/");
    const immutable = rel.startsWith("assets/");
    const ext = extname(real).toLowerCase();
    const type = Object.prototype.hasOwnProperty.call(MIME, ext) ? MIME[ext] : "application/octet-stream";
    let data: Buffer;
    try {
      data = readFileSync(real);
    } catch {
      return send(res, 404, "Not found");
    }
    const reply = packed.reply(real, data, type, req.headers["accept-encoding"]);
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      "Content-Type": type,
      "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
      ...reply.headers,
    });
    res.end(req.method === "HEAD" ? undefined : reply.body);
  };

  const systemStatus = async () => {
    const effectiveModel = effectiveSetting("AGNTI_MODEL", store.db, process.env);
    return buildStatus({
      clock: () => Date.parse(now()),
      release,
      startedAt,
      db: store.db,
      chat: { settings: chat.settings },
      chatModelName: chat.settings?.model
        ?? (typeof effectiveModel === "string" && effectiveModel.trim() !== ""
          ? effectiveModel.trim()
          : null),
      link: opts.link ?? null,
      jobs,
      noticesConfigured: noticesOn(),
      noticeDevices: phones.count(),
      factoryFile: firstFactoryFile(),
    });
  };

  // T88-02: the record, read-only, for other AI apps (the Model Context Protocol), at POST /mcp.
  // Off unless the owner has switched it on, in the app or in the configuration file with a key file of its own.
  // The owner's sign-in cookie is not looked at here, so no web page can read through it.
  const mcp = new OtherApps(dataDir, opts.mcpEnv ?? process.env);
  const mcpMeter = createMcpMeter(() => new Date(now()));
  const appsNow = (): Record<string, unknown> => ({ on: mcp.on, reason: mcp.reason, offers: mcp.offers, byFile: mcp.byFile, path: "/mcp", ...mcpMeter.status() });
  const copyAges = (): { age: number | null; disk: string | null; diskAge: number | null } => {
    const at = Date.parse(now()), days = (iso: string | null): number | null => (iso === null ? null : Math.max(0, at - Date.parse(iso)) / 86_400_000), other = disk.state();
    return { age: days(lastNightly(dataDir, at)), disk: other.name, diskAge: days(other.lastAt) };
  };
  const copiesNow = (): Record<string, unknown> => { const disks = disk.disks(); return { lastAt: lastNightly(dataDir, Date.parse(now())), copies: nightly.count(), other: disk.state(disks), disks }; };
  const MCP_MAX_BODY = 64 * 1024;
  const readMcpBody = (req: IncomingMessage): Promise<{ ok: boolean; value: unknown }> => new Promise((done) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size <= MCP_MAX_BODY) chunks.push(c);
    });
    req.on("error", () => done({ ok: false, value: undefined }));
    req.on("end", () => {
      if (size > MCP_MAX_BODY) return done({ ok: false, value: undefined });
      try {
        done({ ok: true, value: JSON.parse(Buffer.concat(chunks).toString("utf8")) });
      } catch {
        done({ ok: true, value: undefined });
      }
    });
  });
  const mcpError = (res: ServerResponse, status: number, message: string, headers: Record<string, string> = {}) =>
    send(res, status, { jsonrpc: "2.0", id: null, error: { code: -32000, message } }, headers);
  const serveMcp = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (!mcp.on) {
      req.resume();
      return send(res, 404, { error: "offering the record to other apps is switched off" });
    }
    if (!originAllowed(req.headers.origin, req.headers.host)) {
      req.resume();
      return mcpError(res, 403, "This address is not for web pages");
    }
    if (!mcp.matches(req.headers.authorization)) {
      req.resume();
      return mcpError(res, 401, "A key is needed", { "WWW-Authenticate": "Bearer" });
    }
    if (req.method !== "POST") {
      req.resume();
      return mcpError(res, 405, "Use POST", { Allow: "POST" });
    }
    if (!/^application\/json(?:\s*;|$)/i.test(String(req.headers["content-type"] ?? "").trim())) {
      req.resume();
      return mcpError(res, 415, "Send JSON");
    }
    if (!mcpMeter.allow()) {
      req.resume();
      return mcpError(res, 429, "Too many calls this minute; try again shortly", { "Retry-After": "60" });
    }
    const body = await readMcpBody(req);
    if (!body.ok) return mcpError(res, 413, "The message is too large");
    const reply = handleMcp(
      { headers: req.headers, body: body.value },
      { store, offers: mcp.offers, version: release ?? "dev", onRead: () => mcpMeter.read() },
    );
    if (reply.body === null) {
      res.writeHead(reply.status, { ...SECURITY_HEADERS, "Cache-Control": "no-store" });
      res.end();
      return;
    }
    return send(res, reply.status, reply.body);
  };

  const api = async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> => {
    const method = req.method ?? "GET";
    const path = url.pathname;

    if (path === "/api/health" && method === "GET") {
      // Anyone may ask this, so it says no more than these three, also when the record cannot be read just now.
      try {
        return send(res, 200, { ok: true, schema: store.schemaVersion(), record: checkRecord(store.db).ok ? "ok" : "problem" });
      } catch {
        return send(res, 200, { ok: true, schema: -1, record: "problem" });
      }
    }

    if (path === "/api/session") {
      if (method === "GET") {
        const signedIn = sessionOf(req);
        if (signedIn) keepSignedIn(req, res);
        // Only on the computer itself is it said how the code is had again, because that names a folder.
        const here = !signedIn && opts.setupLine != null && fromHere(req);
        return send(res, 200, { signedIn, passkey: passkeySignIn.offered(), ...(here ? { setup: opts.setupLine } : {}) });
      }
      if (!sameOrigin(req)) return send(res, 403, { error: "not from this app" });
      if (method === "POST") {
        const body = await readJson(req);
        const keys = onlyKeys(body, ["code"]);
        if (keys) return send(res, 400, { error: keys });
        if (typeof body.code !== "string") return send(res, 400, { error: "code must be text" });
        const typed = body.code.replace(/[^A-Z0-9]/gi, "").toUpperCase();
        const own = typed !== "" && timingSafeEqual(sha(typed), codeHash);
        // The tries are everybody's together, so somebody else's wrong ones must not keep the owner out. A code of the owner's
        // own that is short could be guessed, so there every try counts.
        if (!(own && codeIsLong) && !codeTries.take()) return send(res, 429, { error: "too many tries; wait a minute" });
        const right = own || (typed !== "" && deviceCode.use(typed));
        if (!right) return send(res, 401, { error: "that code is not right" });
        return send(res, 200, { signedIn: true }, { "Set-Cookie": newSession(req) });
      }
      if (method === "DELETE") {
        const body = await readJson(req);
        const keys = onlyKeys(body, ["others"]);
        if (keys) return send(res, 400, { error: keys });
        if (body.others !== undefined && body.others !== true) return send(res, 400, { error: "others must be true" });
        if (body.others === true) {
          const mine = sessionIdOf(req);
          if (mine === null) return send(res, 401, { error: "sign in first" });
          let ended = 0;
          for (const key of [...sessions.keys()]) if (key !== mine) { sessions.delete(key); ended += 1; }
          deviceCode.forget();
          if (!sessionFile.save(sessions)) return send(res, 500, { error: NOT_SAVED });
          // Whoever holds a lost device could have made a key with it, and that would go on reading after the device is out.
          const apps = mcp.on && !mcp.byFile;
          if (apps) try { mcp.turnOff(); } catch { return send(res, 500, { error: NOT_SAVED }); }
          return send(res, 200, { signedIn: true, ended, ...(apps ? { apps: true } : {}) });
        }
        const mine = sessionIdOf(req);
        if (mine !== null) {
          sessions.delete(mine);
          if (!sessionFile.save(sessions)) return send(res, 500, { error: NOT_SAVED });
        }
        return send(res, 200, { signedIn: false }, { "Set-Cookie": `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${opts.secure ? "; Secure" : ""}` });
      }
    }

    // Signing in with Face ID or Touch ID. Nobody is signed in yet, so the first call tells nothing but a random number.
    if ((path === "/api/session/passkey-options" || path === "/api/session/passkey") && method === "POST") {
      if (!sameOrigin(req)) return send(res, 403, { error: "not from this app" });
      const checking = path === "/api/session/passkey";
      const body = await readJson(req);
      const keys = onlyKeys(body, checking ? ["credentialId", "clientDataJSON", "authenticatorData", "signature"] : []);
      if (keys) return send(res, 400, { error: keys });
      if (!passkeySignIn.offered()) return send(res, 409, { error: "No Face ID set up yet" });
      if (!checking) return send(res, 200, passkeySignIn.options());
      const wrong = passkeySignIn.check(body);
      if (wrong !== null) return send(res, 401, { error: wrong });
      return send(res, 200, { signedIn: true }, { "Set-Cookie": newSession(req) });
    }

    if (!sessionOf(req)) return send(res, 401, { error: "sign in first" });
    if (method !== "GET" && !sameOrigin(req)) return send(res, 403, { error: "not from this app" });
    keepSignedIn(req, res);
    signedInAtFirst.add(req);

    // A short code for one more device, shown on this one.
    if (path === "/api/session/device-code" && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, []);
      if (keys) return send(res, 400, { error: keys });
      const { code, until } = deviceCode.make();
      return send(res, 200, { code, until: new Date(until).toISOString() });
    }

    if (path === "/api/notify") {
      const answer = await notifyRoute({ phones, net: noticeNet, address: pushConfig !== null, now }, method, path, sessionIdOf(req)!, async (keys) => {
        const body = await readJson(req);
        return onlyKeys(body, keys) ?? body;
      });
      return answer === null ? send(res, 404, { error: "not found" }) : send(res, answer.status, answer.body);
    }

    if (path === "/api/notify/test" && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, []);
      if (keys) return send(res, 400, { error: keys });
      if (pushConfig === null && phones.count() === 0) {
        return send(res, 200, { sent: 0, failed: 0, reason: "Phone notices are off." });
      }
      const at = nowMillis();
      if (lastTestNoticeAt !== null && at - lastTestNoticeAt < 30_000) {
        return send(res, 429, { error: "Send one test notice every 30 seconds at most." });
      }
      lastTestNoticeAt = at;
      const [toAddress, toPhones] = await Promise.all([
        pushConfig === null ? { sent: 0, failed: 0 } : sendTestNotice([pushConfig]),
        phones.send(TEST_NOTICE_WORDS, null),
      ]);
      return send(res, 200, { sent: toAddress.sent + toPhones.sent, failed: toAddress.failed + toPhones.failed });
    }

    if (path === "/api/about" && method === "GET") {
      return send(res, 200, { release, schema: store.schemaVersion() });
    }

    if (path === "/api/system" && method === "GET") {
      const status = await systemStatus();
      const listedModels = await modelChoices();
      const settings = settingsWithChoices(
        settingsWithStore(settingsStore, process.env),
        new Map([["AGNTI_MODEL", listedModels]]),
      );
      const parts = buildParts(status, settings);
      const how = (all: { problem: string | null }[]) => ({ count: all.length, bad: all.filter((x) => x.problem !== null).length });
      const running = runningParts({
        record: status.record, notes: status.record === "ok" ? store.count() : 0, door: aiDeps.door.known(), own: { model: chat.settings?.model ?? null, answers: status.chatModel.reachable },
        routes: plans.brief, calendars: how(calendars.list().map((c) => calendars.state(c.id))), mailboxes: how(mail.list().map((b) => mail.how(b.id))),
        code: { key: builds.key() !== null, projects: builds.allCode().length }, speech: listener.speech.view().languages.some((l) => l.ready), recordings: recordings.list().length, copies: copyAges(), devices: status.notices.devices, otherApps: mcp.on,
        second: { configured: status.workshop.configured, reachable: status.workshop.reachable },
      });
      return send(res, 200, { status, settings, parts, running });
    }

    if (path === "/api/system/diagnostics" && method === "GET") {
      const status = await systemStatus();
      const settings = settingsWithStore(settingsStore, process.env);
      // The summary says "today" and "yesterday" by the server's own clock, the one every other route uses.
      return send(res, 200, diagnosticsSummary({ status, settings, now: new Date(now()) }));
    }

    if (path === "/api/system/requests" && method === "GET") {
      return send(res, 200, requestCounts.summary(nowMillis()));
    }

    // Everything as one file. A POST with the app's own header, so no link and no other site can start it.
    if (path === "/api/download" && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, ["confidential"]);
      if (keys) return send(res, 400, { error: keys });
      if (body.confidential !== undefined && typeof body.confidential !== "boolean") return send(res, 400, { error: "confidential must be true or false" });
      return downloads.send(res, { confidential: body.confidential === true, now: new Date(now()), headers: SECURITY_HEADERS });
    }

    const systemSetting = path.match(/^\/api\/system\/settings\/([^/]+)$/);
    if (systemSetting && (method === "PUT" || method === "DELETE")) {
      let name: string;
      try {
        name = decodeURIComponent(systemSetting[1]);
      } catch {
        return send(res, 404, { error: "no such setting" });
      }
      const definition = settingByName(name);
      if (!definition) return send(res, 404, { error: "no such setting" });
      if (!definition.editable) {
        return send(res, 403, { error: "this setting cannot be changed in the app" });
      }
      if (method === "PUT") {
        const body = await readJson(req);
        const keys = onlyKeys(body, ["value"]);
        if (keys) return send(res, 400, { error: keys });
        if (typeof body.value !== "string") return send(res, 400, { error: "value must be text" });
        let listedModels: string[] | null = null;
        if (name === "AGNTI_MODEL") {
          listedModels = await modelChoices();
          if (listedModels.length === 0) {
            return send(res, 400, {
              error: noModelsWords(process.env),
            });
          }
        }
        const checked = name === "AGNTI_MODEL"
          ? checkSettingValue({ ...definition, choices: listedModels ?? [] }, body.value)
          : checkSettingValue(definition, body.value);
        if (!checked.ok) return send(res, 400, { error: checked.error });
        settingsStore.set(name, checked.value);
        console.log(`setting changed: ${name}`);
        if (definition.group === "chat") refreshChat();
        const changed = settingWithStore(name, settingsStore, process.env);
        return send(res, 200, name === "AGNTI_MODEL" ? withChoices(changed, listedModels) : changed);
      }
      settingsStore.delete(name);
      console.log(`setting reset: ${name}`);
      if (definition.group === "chat") refreshChat();
      const reset = settingWithStore(name, settingsStore, process.env);
      if (name === "AGNTI_MODEL") {
        const listedModels = await modelChoices();
        return send(res, 200, withChoices(reset, listedModels));
      }
      return send(res, 200, reset);
    }

    if (path === "/api/packs" && method === "GET") {
      return send(res, 200, { packs: packsInUse(store) });
    }

    // The sample project that ships with AGNTI. The body must be empty: nothing in it can name a
    // folder or a pack, and the folder is fixed in packs/sample.ts.
    if ((path === "/api/sample" || path === "/api/sample/take-out") && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, []);
      if (keys) return send(res, 400, { error: keys });
      const result = path === "/api/sample" ? loadSample(store) : takeOutSample(store);
      return send(res, result.status, result.body);
    }

    // Notes brought in from the screen: first what would come in, then the same files to keep. The words
    // are in the body, and a file's name there is a label that is never opened.
    if ((path === "/api/bring-in/check" || path === "/api/bring-in" || path === "/api/bring-in/look") && method === "POST") {
      const check = path === "/api/bring-in/check", look = path === "/api/bring-in/look";
      let body: Record<string, unknown>;
      try {
        body = await readJson(req, BRING_IN_MAX_BODY);
      } catch (e) {
        if (e instanceof Error && e.message === "too large") return send(res, 413, { error: BRING_IN_TOO_LARGE });
        throw e;
      }
      const keys = onlyKeys(body, look ? ["files"] : check ? ["files", "projectId", "projectName"] : ["files", "projectId", "projectName", "life", "confidential", "overdue", "keepBoth"]);
      if (keys) return send(res, 400, { error: keys });
      // Who could sort what nobody can place by its words: the one on this computer, and the one that answers in Chat.
      const sorters = (): object[] => [...new Map([namedAi(LOCAL_ID), chat.pick!()].flatMap((c) => (c.ok && c.answerer.notes ? [[c.answerer.id, { id: c.answerer.id, name: c.answerer.name === "" ? "Local AI" : c.answerer.name, outside: c.answerer.outside }] as const] : []))).values()];
      const result = look ? lookAtNotes(store, body) : check ? checkNotes(store, body) : bringInNotes(store, body);
      return send(res, result.status, look && result.status === 200 ? { ...result.body, sorters: sorters() } : result.body);
    }

    // A few of those notes at a time, for an AI to say which project each is about. It saves nothing.
    if (path === "/api/bring-in/place" && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, ["ai", "projects", "notes"]);
      if (keys) return send(res, 400, { error: keys });
      const gone = new AbortController();
      res.on("close", () => { if (!res.writableEnded) gone.abort(); });
      const result = await placeNotes((id) => asked(namedAi(id)), (by) => { const all = store.listProjectSummaries(), shut = closedProjects(store, by, all); return all.filter((p) => shut.has(p.id)).map((p) => p.name); }, body, gone.signal, subjects(store.db));
      return res.destroyed ? undefined : send(res, result.status, result.body);
    }

    // The one that answers in Chat, and the others that could be asked now.
    const askable = (id: string) => connected(aiStore.get(), namedAi).filter((a) => a.id === id || !lastFailed(aiStore.get(), a.id));
    if (path === "/api/chat/picked" && method === "GET") {
      const { status, body } = pickedRoute({ tell: chat.picked!, ais: () => { const c = chat.pick!(); return askable(c.ok ? c.answerer.id : c.id); }, now: () => new Date() }, url.searchParams);
      return send(res, status, body);
    }

    if (path === "/api/chat" && method === "GET") {
      const chosen = chat.pick!();
      if (!chosen.ok) return send(res, 200, { on: false, reason: chosen.reason });
      const { id, name, outside, notes, model, pictures } = chosen.answerer;
      const ais = askable(id).map((a) => ({
        id: a.id, name: a.name, notes: a.notes, limit: questionLimit(a.id), words: wordsLimit(a.id), pictures: a.pictures, web: a.web === true, ...(a.code === true ? { code: true } : {}), ...(use.rest(a.id) === null ? {} : { opens: use.rest(a.id)!.until }),
      }));
      const web = webAis(aiStore.get()).map((a) => ({ ...a, limit: questionLimit(a.id) }));
      return send(res, 200, { on: true, id, model: model ?? name, limit: questionLimit(id), words: wordsLimit(id), pictures, ...(id === LOCAL_ID ? {} : { ai: { name, outside, notes } }), ...(web.length === 0 ? {} : { web }), ais });
    }

    if (path === "/api/ais" || path.startsWith("/api/ais/")) {
      const answer = await aiRoute(aiDeps, method, path, async (keys) => {
        const body = await readJson(req);
        return onlyKeys(body, keys) ?? body;
      }, url.searchParams.get("quick") === "1");
      // A plan may have been connected just now.
      if (method !== "GET" && answer !== null && answer.status < 300) void plans.begin();
      return answer === null ? send(res, 404, { error: "not found" }) : send(res, answer.status, answer.body);
    }

    if (path === "/api/chat/suggestions" && method === "GET") {
      // T84-01: `?project=<number>` narrows the questions to that project. It can only narrow.
      const only = projectFilter(url.searchParams.get("project"));
      if (!only.ok) return send(res, 400, { error: only.error });
      if (only.value !== undefined && !store.getProject(only.value)) {
        return send(res, 404, { error: "no such project" });
      }
      try {
        return send(res, 200, { suggestions: chatSuggestions(store.db, new Date(now()), only.value) });
      } catch {
        return send(res, 500, { error: "the record cannot be read" });
      }
    }

    if (path === "/api/chat" && method === "POST") {
      const body = await readJson(req, CHAT_MAX_BODY);
      const keys = onlyKeys(body, ["question", "conversationId", "projectId", "instead", "files", "to", "web", "code", "also", "picked"]);
      if (keys) return send(res, 400, { error: keys });
      await handleChat({ req, store, chat }, body, res);
      return;
    }

    if (path === "/api/chat/stop" || path === "/api/chats" || path.startsWith("/api/chats/")) {
      const answer = await chatRoute({ store, chat, opened: (id) => standingJobs.seen(id) }, method, path, url.searchParams, async (keys) => {
        const body = await readJson(req);
        return onlyKeys(body, keys) ?? body;
      });
      if (answer === null) return send(res, 404, { error: "not found" });
      if (answer.picture === undefined) return send(res, answer.status, answer.body);
      // Only ever a picture, told from its own bytes when it was taken in. It is not kept in a cache that outlives a deletion.
      res.writeHead(200, { ...SECURITY_HEADERS, "Content-Type": answer.picture.type, "Content-Length": answer.picture.data.length, "Cache-Control": "no-store", "Content-Disposition": "inline" });
      res.end(answer.picture.data);
      return;
    }

    if (path === "/api/standing" || path.startsWith("/api/standing/")) {
      const saveId = req.headers["x-agnti-save"];
      const once = { find: (body: unknown) => savedOnce.find(saveId, body), keep: (body: unknown, job: number) => savedOnce.keep(saveId, body, job) };
      const answer = await standingRoute({ ...standingDeps, once }, method, path, async (keys) => {
        const body = await readJson(req);
        return onlyKeys(body, keys) ?? body;
      });
      return answer === null ? send(res, 404, { error: "not found" }) : send(res, answer.status, answer.body);
    }

    if (path === "/api/work" || path.startsWith("/api/work/")) {
      const answer = await workRoute(workDeps, method, path, async (keys) => { const body = await readJson(req); return onlyKeys(body, keys) ?? body; });
      return answer === null ? send(res, 404, { error: "not found" }) : send(res, answer.status, answer.body);
    }

    if (path === "/api/compare" || path.startsWith("/api/compare/")) {
      const answer = await compareRoute(compares, method, path, async (keys) => { const body = await readJson(req, CHAT_MAX_BODY); return onlyKeys(body, keys) ?? body; });
      return answer === null ? send(res, 404, { error: "not found" }) : send(res, answer.status, answer.body);
    }

    if (path === "/api/use") {
      const answer = await useRoute({ use, ais: aiStore, standing: standingJobs }, method, path, async () => { const body = await readJson(req); return onlyKeys(body, ["share"]) ?? body; });
      return answer === null ? send(res, 404, { error: "not found" }) : send(res, answer.status, answer.body);
    }

    if (path === "/api/plans" || path === "/api/plans/routes" || path === "/api/plans/again") {
      const answer = await plansRoute(plans, method, path, async (keys) => { const body = await readJson(req); return onlyKeys(body, keys) ?? body; });
      return answer === null ? send(res, 404, { error: "not found" }) : send(res, answer.status, answer.body);
    }

    if (path === "/api/building" || path.startsWith("/api/building/")) {
      const answer = await buildingRoute(buildingDeps, method, path, async (keys) => {
        const body = await readJson(req);
        return onlyKeys(body, keys) ?? body;
      });
      return answer === null ? send(res, 404, { error: "not found" }) : send(res, answer.status, answer.body);
    }

    if (path === "/api/recordings" || path.startsWith("/api/recordings/")) {
      const answer = await desk.route(method, path, url.searchParams, async (keys) => {
        const body = await readJson(req);
        return onlyKeys(body, keys) ?? body;
      }, async (most) => {
        const sound = await readSound(req, most);
        if (signedInAtFirst.has(req) && !sessionOf(req)) throw new SignedOut();
        return sound;
      });
      return answer === null ? send(res, 404, { error: "not found" }) : send(res, answer.status, answer.body);
    }

    if (path === "/api/calendar" || path.startsWith("/api/calendar/") || path === "/api/calendars" || path.startsWith("/api/calendars/")) {
      const answer = await calendarRoute({ store, calendars, reader: calendarReader, ais: aiStore, now }, method, path, url.searchParams, async (keys) => {
        const body = await readJson(req);
        return onlyKeys(body, keys) ?? body;
      });
      return answer === null ? send(res, 404, { error: "not found" }) : send(res, answer.status, answer.body);
    }

    if (path === "/api/mail" || path === "/api/mailboxes" || path.startsWith("/api/mail/") || path.startsWith("/api/mailboxes/")) {
      const answer = await mailRoute({ store, mail, reader: mailReader, ais: aiStore, now, calendars: {
        of: (box) => calendars.list().filter((c) => c.box === box).length, connect: (box, place) => calendarReader.connect(box, place, MOST_CALENDARS),
        again: (box) => { for (const c of calendars.list()) if (c.box === box) void calendarReader.read(c.id); },
        share: (box, shared) => { for (const c of calendars.list()) if (c.box === box) calendars.change(c.id, { shared }); },
        gone: (box) => { calendarReader.leave(box); for (const c of calendars.list()) if (c.box === box) { calendarReader.halt(c.id); calendars.remove(c.id); } },
      } }, method, path, url.searchParams, async (keys) => {
        const body = await readJson(req);
        return onlyKeys(body, keys) ?? body;
      });
      return answer === null ? send(res, 404, { error: "not found" }) : send(res, answer.status, answer.body);
    }

    if (path === "/api/feedback" && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, ["kind", "about", "note"]);
      if (keys) return send(res, 400, { error: keys });
      const kind = body.kind;
      if (kind !== "answer" && kind !== "job" && kind !== "screen") {
        return send(res, 400, { error: "kind must be answer, job or screen" });
      }
      if (body.about !== undefined && !hasWords(body.about)) {
        return send(res, 400, { error: "about must be words" });
      }
      if (body.note !== undefined && !hasWords(body.note)) {
        return send(res, 400, { error: "note must be words" });
      }
      try {
        // Sent again after a lost answer, or marked twice in the same words: one is enough.
        const saved = feedback.open().find((f) => f.kind === kind && f.about === (body.about ?? null) && f.note === (body.note ?? null)) ?? feedback.add({ kind, about: body.about, note: body.note });
        console.log(`feedback: ${feedback.countOpen()} open`);
        return send(res, 201, { id: saved.id });
      } catch (e) {
        if (e instanceof Error && e.name === "FeedbackLimit") {
          return send(res, 429, { error: e.message });
        }
        if (fromDb(e)) throw e;
        const words = e instanceof Error ? e.message : "check the feedback";
        return send(res, 400, { error: words });
      }
    }

    if (path === "/api/feedback" && method === "GET") {
      return send(res, 200, { open: feedback.open() });
    }

    // T77-01: a "This was wrong" note is settled. It is kept and marked with the time, never
    // removed; settling it twice changes nothing and answers the same.
    const settle = path.match(/^\/api\/feedback\/(\d+)\/close$/);
    if (settle && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, []);
      if (keys) return send(res, 400, { error: keys });
      const id = Number(settle[1]);
      const note = feedback.get(id);
      if (!note) return send(res, 404, { error: "no such note" });
      const closed = note.closedAt !== null ? note : feedback.close(id);
      return send(res, 200, { closed: true, closedAt: closed?.closedAt ?? null });
    }

    if (path === "/api/jobs" && method === "GET") {
      const filter = url.searchParams.get("filter") ?? "running";
      if (filter !== "running" && filter !== "needs-you" && filter !== "finished") {
        return send(res, 400, { error: "filter must be running, needs-you or finished" });
      }
      return send(res, 200, { jobs: jobs.list(filter as JobFilter) });
    }

    if (path === "/api/spend" && method === "GET") {
      return send(res, 200, spendView());
    }
    if (path === "/api/spend" && method === "PUT") {
      const body = await readJson(req);
      const wrong = onlyKeys(body, ["limitPence"]);
      if (wrong) return send(res, 400, { error: wrong });
      const pence = body.limitPence;
      if (typeof pence !== "number" || !Number.isSafeInteger(pence) || pence < 0 || pence > MOST_LIMIT_PENCE) return send(res, 400, { error: `A limit is from £0 to £${(MOST_LIMIT_PENCE / 100).toLocaleString("en-GB")}.` });
      if (meter.damaged) return send(res, 409, { error: "What was spent this month cannot be read. Look at ais/spent.json in AGNTI's data folder." });
      meter.setLimit(pence);
      return send(res, 200, spendView());
    }

    if (path === "/api/jobs" && method === "POST") {
      const body = await readJson(req);
      const result = startRoute({ jobs, approvals, steps, record: store, leftForJobsPence: Math.max(0, meter.limitPence - meter.spentPence()) }, body, new Date(now()));
      if (result.approvalId) notify("approval", workApprovalAddress(result.approvalId));
      return send(res, result.status, result.body);
    }

    // T74-01: whether the person has kept a note and whether a passkey is set up, as yes or no.
    if (path === "/api/first-day" && method === "GET") {
      return send(res, 200, firstDayFacts(store.db));
    }

    if (path === "/api/today" && method === "GET") {
      const result = promiseTodayBody(store.db, new Date(now()));
      return send(res, result.status, result.body);
    }

    if (path === "/api/activity" && method === "GET") {
      // One is made every night, so a backup is no news: System says when the last was.
      return send(res, 200, { events: activitySince(store.db, url.searchParams.get("since"), now(), null, buildingNews(builds)) });
    }

    if (path === "/api/brief" && method === "GET") {
      const result = promiseBriefBody(store.db, new Date(now()));
      return send(res, result.status, result.body);
    }

    if (path === "/api/schedules" && method === "GET") {
      const result = listSchedules(schedules);
      return send(res, result.status, result.body);
    }

    if (path === "/api/schedules" && method === "POST") {
      const body = await readJson(req);
      const result = addSchedule(schedules, body);
      return send(res, result.status, result.body);
    }

    const scheduleAction = path.match(/^\/api\/schedules\/([^/]+)\/(pause|end)$/);
    if (scheduleAction && method === "POST") {
      let id: string;
      try { id = decodeURIComponent(scheduleAction[1]); } catch { return send(res, 404, { error: "no such schedule" }); }
      const body = await readJson(req);
      if (scheduleAction[2] === "pause") {
        const result = pauseSchedule(schedules, id, body);
        return send(res, result.status, result.body);
      }
      const keys = onlyKeys(body, []);
      if (keys) return send(res, 400, { error: keys });
      const result = endSchedule(schedules, id);
      return send(res, result.status, result.body);
    }

    if (path === "/api/rules" && method === "GET") {
      const result = rulesBody(rulesFile);
      return send(res, result.status, result.body);
    }

    if (path === "/api/workers" && method === "GET") {
      const result = workersBody(opts.workersDir ?? null);
      return send(res, result.status, result.body);
    }

    // T70-01: which factory this request is about. With no name it is the first, as before.
    const factoryOf = (): FactoryPick =>
      factoryPlaces(opts, url.searchParams.has("factory") ? url.searchParams.get("factory") : null);

    // T70-01: every factory this server knows, each with the few things a list shows.
    if (path === "/api/factories" && method === "GET") {
      const list = listFactories(opts);
      return send(res, 200, {
        factories: list.factories.map((factory) => ({
          name: factory.name,
          ...factorySummary(readFactoryStatus(factory.file)),
        })),
        more: list.more,
        problem: list.problem,
      });
    }

    if (path === "/api/factory" && method === "GET") {
      const pick = factoryOf();
      if (!pick.ok) return send(res, pick.status, { error: pick.error });
      return send(res, 200, readFactoryStatus(pick.places.file));
    }

    // T63-04: one waiting change, read for the review screen. Read-only.
    const factoryChange = path.match(/^\/api\/factory\/changes\/([^/]+)$/);
    if (factoryChange && method === "GET") {
      const pick = factoryOf();
      if (!pick.ok) return send(res, pick.status, { error: pick.error });
      const folder = pick.places.changes;
      if (folder === null) return send(res, 409, { error: "Reviewing changes is not set up." });
      let name: string;
      try {
        name = decodeURIComponent(factoryChange[1]);
      } catch {
        return send(res, 404, { error: "no such change" });
      }
      const change = readFactoryChange(folder, name);
      if (!change.found) return send(res, 404, { error: "no such change" });
      // T63-08: the mark kept for this change, if marks are kept here; never a reason to fail.
      const marked = markFor(pick.places.inbox, change.task);
      return send(res, 200, {
        task: change.task,
        tooLarge: change.tooLarge,
        diff: change.diff,
        mark: marked?.mark ?? null,
        note: marked?.note ?? "",
        markedAt: marked?.markedAt ?? null,
      });
    }

    // T63-08: the marks kept on waiting changes. The list is read-only.
    if (path === "/api/factory/changes" && method === "GET") {
      const pick = factoryOf();
      if (!pick.ok) return send(res, pick.status, { error: pick.error });
      if (pick.places.changes === null) return send(res, 409, { error: "Reviewing changes is not set up." });
      return send(res, 200, listMarks(pick.places.inbox));
    }

    // T63-08: keep, change or clear one mark. Writes one file in the factory inbox and nothing else.
    const factoryMark = path.match(/^\/api\/factory\/changes\/([^/]+)\/mark$/);
    if (factoryMark && method === "PUT") {
      const body = await readJson(req);
      const keys = onlyKeys(body, ["mark", "note"]);
      if (keys) return send(res, 400, { error: keys });
      const pick = factoryOf();
      if (!pick.ok) return send(res, pick.status, { error: pick.error });
      const folder = pick.places.changes;
      if (folder === null) return send(res, 409, { error: "Reviewing changes is not set up." });
      let name: string;
      try {
        name = decodeURIComponent(factoryMark[1]);
      } catch {
        return send(res, 404, { error: "no such change" });
      }
      if (!hasFactoryChange(folder, name)) return send(res, 404, { error: "no such change" });
      const result = setMark(pick.places.inbox, name, body, now());
      return send(res, result.status, result.body);
    }

    if (path === "/api/factory/tasks") {
      if (method === "GET") {
        const pick = factoryOf();
        if (!pick.ok) return send(res, pick.status, { error: pick.error });
        const result = listTasks(pick.places.inbox);
        return send(res, result.status, result.body);
      }
      if (method === "POST") {
        const body = await readJson(req);
        const pick = factoryOf();
        if (!pick.ok) return send(res, pick.status, { error: pick.error });
        const result = queueTask(pick.places.inbox, body, now());
        return send(res, result.status, result.body);
      }
    }

    const factoryTaskAction = path.match(/^\/api\/factory\/tasks\/([^/]+)\/(hold|release)$/);
    if (factoryTaskAction && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, []);
      if (keys) return send(res, 400, { error: keys });
      const pick = factoryOf();
      if (!pick.ok) return send(res, pick.status, { error: pick.error });
      const result = factoryTaskAction[2] === "hold"
        ? holdTask(pick.places.inbox, factoryTaskAction[1])
        : releaseTask(pick.places.inbox, factoryTaskAction[1]);
      return send(res, result.status, result.body);
    }

    if (path === "/api/approvals" && method === "GET") {
      const waiting = approvals.waiting(now()).map((a) => ({
        ...a,
        jobTitle: jobs.get(a.jobId)?.title ?? "",
      }));
      return send(res, 200, { approvals: waiting });
    }

    // The devices whose Face ID or Touch ID signs in here, and taking one away.
    if (path === "/api/passkeys" && method === "GET") {
      return send(res, 200, { passkeys: passkeys.active().map((p) => ({ id: p.credentialId, name: p.name, addedAt: p.createdAt, usedAt: p.lastUsedAt })) });
    }
    const passkeyOne = path.match(/^\/api\/passkeys\/([^/]+)$/);
    if (passkeyOne && CREDENTIAL_ID.test(passkeyOne[1]!) && method === "DELETE") {
      const body = await readJson(req);
      const keys = onlyKeys(body, []);
      if (keys) return send(res, 400, { error: keys });
      if (passkeys.get(passkeyOne[1]!) === null) return send(res, 404, { error: "That one is not here any more." });
      passkeys.retire(passkeyOne[1]!);
      return send(res, 200, { removed: true });
    }

    if (path === "/api/passkeys/options" && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, []);
      if (keys) return send(res, 400, { error: keys });
      const result = registrationOptions(passkeyDeps);
      return send(res, result.status, result.body);
    }

    if (path === "/api/passkeys" && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, ["name", "clientDataJSON", "attestationObject"]);
      if (keys) return send(res, 400, { error: keys });
      const result = register(passkeyDeps, body);
      return send(res, result.status, result.body);
    }

    const approvalPasskeyOptions = path.match(/^\/api\/approvals\/([^/]+)\/passkey-options$/);
    if (approvalPasskeyOptions && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, []);
      if (keys) return send(res, 400, { error: keys });
      let id: string;
      try { id = decodeURIComponent(approvalPasskeyOptions[1]); } catch { return send(res, 404, { error: "Approval not found" }); }
      const result = approvalOptions(passkeyDeps, id);
      return send(res, result.status, result.body);
    }

    const approvalPasskey = path.match(/^\/api\/approvals\/([^/]+)\/passkey$/);
    if (approvalPasskey && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, ["answer", "credentialId", "clientDataJSON", "authenticatorData", "signature"]);
      if (keys) return send(res, 400, { error: keys });
      let id: string;
      try { id = decodeURIComponent(approvalPasskey[1]); } catch { return send(res, 404, { error: "Approval not found" }); }
      const result = answerWithPasskey(passkeyDeps, id, body);
      return send(res, result.status, result.body);
    }

    const approvalOne = path.match(/^\/api\/approvals\/([^/]+)$/);
    if (approvalOne && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, ["answer"]);
      if (keys) return send(res, 400, { error: keys });
      const answer = body.answer;
      if (answer !== "approve" && answer !== "decline") {
        return send(res, 400, { error: 'answer must be "approve" or "decline"' });
      }
      let id: string;
      try { id = decodeURIComponent(approvalOne[1]); } catch { return send(res, 404, { error: "no such approval" }); }
      const approval = approvals.get(id);
      if (!approval) return send(res, 404, { error: "no such approval" });
      if (approval.state !== "waiting") return send(res, 409, { error: "this was already answered" });
      if (jobs.get(approval.jobId)?.status !== "needs-you") return send(res, 409, { error: JOB_NOT_WAITING });
      const answered = approvals.answer(id, answer, "session");
      if (answered.state === "approved") {
        jobs.release(answered.jobId);
      } else {
        jobs.finish(answered.jobId, "stopped", "Not approved");
      }
      return send(res, 200, { approval: answered, job: jobs.get(answered.jobId) });
    }

    const jobRedirect = path.match(/^\/api\/jobs\/([^/]+)\/redirect$/);
    if (jobRedirect && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, ["instruction"]);
      if (keys) return send(res, 400, { error: keys });
      const instruction = typeof body.instruction === "string" ? body.instruction : "";
      const prompt = redirectPrompt(instruction);
      if (!prompt.ok) return send(res, 400, { error: prompt.error });
      let id: string;
      try { id = decodeURIComponent(jobRedirect[1]); } catch { return send(res, 404, { error: "no such job" }); }
      const job = jobs.get(id);
      if (!job) return send(res, 404, { error: "no such job" });
      if (job.status !== "running") {
        return send(res, 409, { error: "only a running job can take a new instruction" });
      }
      const full = redirectPrompt(instruction, job.lastStep ?? undefined);
      if (!full.ok) return send(res, 400, { error: full.error });
      if (!linkDispatch) return send(res, 503, { error: "the workshop link is off" });
      try {
        await linkDispatch.redirect(id, full.text);
      } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        return send(res, 502, { error: reason });
      }
      return send(res, 202, { job });
    }

    const jobStop = path.match(/^\/api\/jobs\/([^/]+)\/stop$/);
    if (jobStop && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, []);
      if (keys) return send(res, 400, { error: keys });
      let id: string;
      try { id = decodeURIComponent(jobStop[1]); } catch { return send(res, 404, { error: "no such job" }); }
      const job = jobs.get(id);
      if (!job) return send(res, 404, { error: "no such job" });
      if (job.status === "passed" || job.status === "failed" || job.status === "stopped") {
        return send(res, 409, { error: "already finished" });
      }
      if (job.status === "stopping") return send(res, 202, { job });
      return send(res, 202, { job: jobs.stopping(id) });
    }

    const jobOne = path.match(/^\/api\/jobs\/([^/]+)$/);
    if (jobOne && method === "GET") {
      let id: string;
      try { id = decodeURIComponent(jobOne[1]); } catch { return send(res, 404, { error: "no such job" }); }
      const result = jobDetail({ jobs, approvals, steps, record: store }, id);
      if (result.status === 404) {
        const legacy = jobs.get(id);
        if (legacy) return send(res, 200, { job: legacy });
      }
      return send(res, result.status, result.body);
    }

    if (path === "/api/projects" && method === "GET") {
      const emptied = emptiedBySample(store.db);
      return send(res, 200, { projects: store.listProjectSummaries().filter((project) => !emptied.has(project.id)) });
    }
    if (path === "/api/projects" && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, ["name", "life"]);
      if (keys) return send(res, 400, { error: keys });
      const name = projectName(body.name);
      if (!name.ok) return send(res, 400, { error: name.error });
      if (body.life !== undefined && body.life !== "work" && body.life !== "personal") {
        return send(res, 400, { error: "life must be work or personal" });
      }
      const duplicate = "A project with that name already exists.";
      const taken = store.listProjects().find((project) => project.name === name.value);
      if (taken !== undefined && !emptiedBySample(store.db).has(taken.id)) {
        return send(res, 409, { error: duplicate });
      }
      try {
        // The sample's emptied project is not in any list, so it gives its name up to one the person makes.
        if (taken !== undefined) store.renameProject(taken.id, `${taken.name.slice(0, 60)} (sample ${taken.id})`);
        const id = store.addProject(name.value, body.life === "personal" ? "personal" : "work");
        return send(res, 201, { id });
      } catch (e) {
        if (e instanceof Error && /UNIQUE constraint failed: projects\.name/.test(e.message)) {
          return send(res, 409, { error: duplicate });
        }
        throw e;
      }
    }

    // T72-01: rename a project. Only its name changes; its items keep it by its number.
    const projectRename = path.match(/^\/api\/projects\/(\d+)$/);
    if (projectRename && method === "PUT") {
      const body = await readJson(req);
      const keys = onlyKeys(body, ["name"]);
      if (keys) return send(res, 400, { error: keys });
      const name = projectName(body.name);
      if (!name.ok) return send(res, 400, { error: name.error });
      const id = Number(projectRename[1]);
      const project = Number.isSafeInteger(id) && id >= 1 ? store.getProject(id) : null;
      if (!project) return send(res, 404, { error: "no such project" });
      const duplicate = "A project with that name already exists.";
      if (project.name === name.value) return send(res, 200, { id: project.id, name: project.name });
      if (store.listProjects().some((other) => other.id !== project.id && other.name === name.value)) {
        return send(res, 409, { error: duplicate });
      }
      try {
        if (!store.renameProject(project.id, name.value)) return send(res, 404, { error: "no such project" });
        return send(res, 200, { id: project.id, name: name.value });
      } catch (e) {
        if (e instanceof Error && /UNIQUE constraint failed: projects\.name/.test(e.message)) {
          return send(res, 409, { error: duplicate });
        }
        throw e;
      }
    }

    const projectOne = path.match(/^\/api\/projects\/([^/]+)(\/items)?$/);
    if (projectOne && method === "GET") {
      let id: number | null = null;
      try {
        const raw = decodeURIComponent(projectOne[1]);
        if (/^\d+$/.test(raw)) {
          const n = Number(raw);
          if (Number.isSafeInteger(n) && n >= 1) id = n;
        }
      } catch {
        // A malformed project number has no project.
      }
      const project = id === null ? null : store.getProject(id);
      if (!project) return send(res, 404, { error: "no such project" });
      if (projectOne[2] === "/items") {
        return send(res, 200, {
          project,
          items: store.listProjectItems(project.id, { limit: PROJECT_ITEMS_LIMIT }),
        });
      }
      const page = projectPage(store, project.id, new Date(now()));
      if (!page) return send(res, 404, { error: "no such project" });
      const brief = keeper.view(project.id);
      return send(res, 200, { ...page, zone: zoneHere(), brief, ...(holdsSample(store.db, project.id) ? { sample: true } : {}) });
    }

    // Every project on one page. Asking for it to be written is the owner's own press, so an AI paid by use may do it too.
    if (path === "/api/across" && (method === "GET" || method === "POST")) {
      const emptied = emptiedBySample(store.db);
      const list = (): ReturnType<typeof across> => across(store, new Date(now())).filter((p) => !emptied.has(p.id));
      if (method === "POST") {
        const keys = onlyKeys(await readJson(req), []);
        if (keys) return send(res, 400, { error: keys });
        const started = keeper.startAll(list().filter((p) => p.readable).map((p) => p.id));
        if (!started.ok) return send(res, started.status, { error: started.error });
      }
      return send(res, method === "POST" ? 202 : 200, { projects: list(), ...keeper.state() });
    }

    // Where a project stands, written again by an AI from its notes and conversations.
    const projectBrief = path.match(/^\/api\/projects\/(\d+)\/brief$/);
    if (projectBrief && (method === "POST" || method === "GET")) {
      const id = Number(projectBrief[1]);
      if (method === "POST") {
        const body = await readJson(req);
        const keys = onlyKeys(body, []);
        if (keys) return send(res, 400, { error: keys });
        const started = keeper.start(id);
        if (!started.ok) return send(res, started.status, { error: started.error });
      } else if (!store.getProject(id)) return send(res, 404, { error: "no such project" });
      return send(res, method === "POST" ? 202 : 200, keeper.view(id));
    }

    // T88-02: whether other AI apps may read the record, for the owner's System screen.
    // The key itself is never part of this, nor anything that was asked.
    if (path === "/api/mcp/status" && method === "GET") {
      return send(res, 200, appsNow());
    }
    // Turned on with a key that is said once, here. Nothing else gives it out, and no log has it.
    if (path === "/api/mcp" && method === "PUT") {
      const b = await readJson(req, 1_000), { on, offers, key } = b;
      if (Object.keys(b).some((k) => !["on", "offers", "key"].includes(k)) || (on !== undefined && typeof on !== "boolean") || (offers !== undefined && !OFFERS.includes(offers as McpOffers)) || (key !== undefined && key !== "new")) return send(res, 400, { error: "say on, offers or a new key" });
      if (mcp.byFile) return send(res, 409, { error: "This is set in the settings file on the computer AGNTI runs on. Take AGNTI_MCP out of it to change it here." });
      let made: string | null = null;
      if (on === false) mcp.turnOff();
      else if (key === "new" || (on === true && !mcp.on)) made = mcp.newKey(offers as McpOffers | undefined);
      else if (offers !== undefined) mcp.offer(offers as McpOffers);
      return send(res, 200, { ...appsNow(), ...(made === null ? {} : { key: made }) });
    }
    if (path === "/api/backups" && method === "GET") return send(res, 200, copiesNow());
    if (path === "/api/backups" && method === "PUT") {
      const b = await readJson(req, 8_000);
      if (Object.keys(b).some((k) => k !== "disk") || (b.disk !== null && typeof b.disk !== "string")) return send(res, 400, { error: "say which disk" });
      if (!disk.choose(b.disk as string | null)) return send(res, 409, { error: "That disk isn't connected to the computer AGNTI runs on." });
      if (b.disk !== null) await disk.make();
      return send(res, 200, copiesNow());
    }
    if (path === "/api/backups/now" && method === "POST") {
      try { await nightly.make(); } catch (e) { return send(res, 409, { error: e instanceof Error && /not whole|free space/.test(e.message) ? `${e.message.replace(/^n/, "N").replace(/\.?$/, "")}.` : "The copy could not be made. Look whether there is room on the disk." }); }
      await disk.make();
      return send(res, 200, copiesNow());
    }

    if (path === "/api/search" && method === "GET") {
      const q = searchQuery(url.searchParams.get("q"));
      if (!q.ok) return send(res, 400, { error: q.error });
      const project = projectFilter(url.searchParams.get("project"));
      if (!project.ok) return send(res, 400, { error: project.error });
      if (project.value !== undefined && !store.getProject(project.value)) {
        return send(res, 404, { error: "no such project" });
      }
      const kinds = kindsFilter(url.searchParams.get("kinds"));
      if (!kinds.ok) return send(res, 400, { error: kinds.error });
      // One more than is shown, so that the owner is told when there are others.
      const hits = store.search(q.value, { projectId: project.value, kinds: kinds.value, limit: SEARCH_SHOWN + 1 });
      return send(res, 200, { hits: hits.slice(0, SEARCH_SHOWN), ...(hits.length > SEARCH_SHOWN ? { more: true } : {}) });
    }

    if (path === "/api/context" && method === "GET") {
      // T99-08: a project only narrows what is returned; nothing else in the query is passed on.
      const project = projectFilter(url.searchParams.get("project"));
      if (!project.ok) return send(res, 400, { error: project.error });
      if (project.value !== undefined && !store.getProject(project.value)) {
        return send(res, 404, { error: "no such project" });
      }
      const request: { words?: number; projectId?: number } = { projectId: project.value };
      if (url.searchParams.has("words")) {
        const words = contextWords(url.searchParams.get("words"));
        if (!words.ok) return send(res, 400, { error: words.error });
        request.words = words.value;
      }
      return send(res, 200, buildContext(store, url.searchParams.get("q") ?? "", request));
    }

    // C3: what the owner says is saved at once, with Undo.
    if (path === "/api/records" && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, ["kind", "text", "projectId", "confidential", "from"]);
      if (keys) return send(res, 400, { error: keys });
      // T73-01: an item may be marked confidential as it is saved. It is a plain yes or no;
      // anything else is refused, so a slip can never save an item as open by mistake.
      if (body.confidential !== undefined && typeof body.confidential !== "boolean") {
        return send(res, 400, { error: "confidential must be true or false" });
      }
      const kind = body.kind === undefined ? "note" : body.kind;
      if (typeof kind !== "string" || !KINDS.has(kind)) {
        return send(res, 400, { error: "kind must be fact, decision, commitment or note" });
      }
      const text = recordText(body.text);
      if (!text.ok) return send(res, 400, { error: text.error });
      let projectId: number | undefined;
      if (body.projectId != null) {
        if (typeof body.projectId !== "string" && typeof body.projectId !== "number") {
          return send(res, 400, { error: "project must be a project number" });
        }
        const project = body.projectId === "" ? { ok: false as const, error: "project must be a project number" } : projectFilter(String(body.projectId));
        if (!project.ok) return send(res, 400, { error: project.error });
        projectId = project.value;
      }
      if (projectId !== undefined && !store.getProject(projectId)) {
        return send(res, 404, { error: "no such project" });
      }
      // The same save once more, after its reply was lost: the note is there. One that was taken back since is saved anew.
      const saveId = req.headers["x-agnti-save"];
      const before = savedOnce.find(saveId, body);
      const there = before === null ? null : store.get(before);
      const undoUntil = (item: { importedAt: string }) => new Date(Date.parse(item.importedAt) + undoSeconds * 1000).toISOString();
      if (there && there.retractedAt === null) return send(res, 200, { item: there, undoUntil: undoUntil(there) });
      // An answer that is kept says which AI wrote it, and is never taken for something the owner said.
      const from = body.from === undefined ? null : answerSource(store, keptFor(chat, store), body.from);
      if (from !== null && !from.ok) return send(res, from.status, { error: from.error });
      // Its first try arrived openly, the reply was lost, and then it was made confidential: the open one is taken back.
      const openId = body.confidential === true ? savedOnce.sameWords(saveId, text.value) : null;
      const open = openId === null ? null : store.get(openId);
      const item = store.inTransaction(() => {
        if (open !== null && !open.confidential && open.supersededBy === null) store.retract(open.id, Number.MAX_SAFE_INTEGER);
        return from === null
          ? store.save({ kind: kind as Kind, text: text.value, origin: "said", sourceId: conversation(), projectId, confidential: body.confidential === true })
          : store.save({ kind: kind as Kind, text: text.value, origin: "inferred", sourceId: store.addSource(from.source), projectId, confidential: body.confidential === true || from.closed });
      });
      savedOnce.keep(saveId, body, item.id, text.value);
      return send(res, 201, { item, undoUntil: undoUntil(item) });
    }

    // T79-01: the person has read an item against its source again and it still holds. Only
    // the day it was last checked changes; the item's words, kind and project do not.
    const recheck = path.match(/^\/api\/records\/(\d+)\/checked$/);
    if (recheck && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, []);
      if (keys) return send(res, 400, { error: keys });
      const id = Number(recheck[1]);
      const item = Number.isSafeInteger(id) ? store.get(id) : null;
      if (!item) return send(res, 404, { error: "no such record" });
      if (item.retractedAt !== null) return send(res, 409, { error: "this item was taken back" });
      if (item.supersededBy !== null) return send(res, 409, { error: "this item has already been replaced" });
      store.markChecked(id);
      return send(res, 200, { item: store.get(id) });
    }

    // T71-02: correct an item. The old one is kept and marked as replaced.
    const replace = path.match(/^\/api\/records\/(\d+)\/replace$/);
    if (replace && method === "POST") {
      const body = await readJson(req);
      const keys = onlyKeys(body, ["text", "kind", "projectId"]);
      if (keys) return send(res, 400, { error: keys });
      const text = recordText(body.text);
      if (!text.ok) return send(res, 400, { error: text.error });
      if (body.kind !== undefined && (typeof body.kind !== "string" || !KINDS.has(body.kind))) {
        return send(res, 400, { error: CORRECT_KIND_WORDS });
      }
      // T76-01: a correction may move the item to another project. Only a project's own
      // number is taken; anything else is refused before the record is touched.
      let moveTo: number | undefined;
      if (body.projectId !== undefined) {
        if (typeof body.projectId !== "number" || !Number.isSafeInteger(body.projectId) || body.projectId < 1) {
          return send(res, 400, { error: "project must be a project number" });
        }
        moveTo = body.projectId;
      }
      const result = correctItem(store, Number(replace[1]), text.value, body.kind as Kind | undefined, moveTo);
      return send(res, result.status, result.body);
    }

    const one = path.match(/^\/api\/records\/(\d+)(\/undo|\/history|\/done|\/due)?$/);
    if (one) {
      const id = Number(one[1]);
      if (one[2] === "/undo" && method === "POST") {
        const body = await readJson(req);
        const keys = onlyKeys(body, []);
        if (keys) return send(res, 400, { error: keys });
        if (!store.get(id)) return send(res, 404, { error: "no such record" });
        // T71-02: a correction is not taken back with Undo. The item it replaced would stay
        // replaced, and neither would be current. It is corrected again instead.
        if (replacesAnother(store, id)) return send(res, 409, { undone: false, error: CORRECT_NO_UNDO });
        return store.retract(id, undoSeconds)
          ? send(res, 200, { undone: true })
          : send(res, 409, { undone: false, error: "too late to undo; supersede it instead" });
      }
      if (one[2] === "/done" && method === "POST") {
        const body = await readJson(req);
        const keys = onlyKeys(body, []);
        if (keys) return send(res, 400, { error: keys });
        const result = markPromiseDone(store, id, undoSeconds);
        return send(res, result.status, result.body);
      }
      if (one[2] === "/due" && method === "POST") {
        const body = await readJson(req);
        const keys = onlyKeys(body, ["due", "when"]);
        if (keys) return send(res, 400, { error: keys });
        const result = movePromiseDue(store, id, body, now(), undoSeconds);
        return send(res, result.status, result.body);
      }
      if (!one[2] && method === "GET") {
        const whole = readItem(store, id);
        return whole ? send(res, 200, whole) : send(res, 404, { error: "no such record" });
      }
      if (!store.get(id)) return send(res, 404, { error: "no such record" });
      if (one[2] === "/history" && method === "GET") return send(res, 200, { history: store.history(id) });
    }

    if (ONLY_READ.has(path)) {
      res.setHeader("Allow", "GET");
      return send(res, 405, { error: "this address can only be read" });
    }
    return send(res, 404, { error: "no such address" });
  };

  const server = createServer(async (req, res) => {
    const began = performance.now();
    let counted = false;
    const countRequest = () => {
      if (counted) return;
      counted = true;
      try {
        const took = Math.max(0, Math.round(performance.now() - began));
        requestCounts.record(nowMillis(), res.statusCode, took);
      } catch {
        // Counting never holds up or fails a request.
      }
    };
    res.once("finish", countRequest);
    res.once("close", countRequest);
    try {
      const target = req.url ?? "/";
      if (!target.startsWith("/")) return send(res, 400, "Bad request");
      const cut = target.search(/[?#]/);
      const rawPath = cut === -1 ? target : target.slice(0, cut);
      let url: URL;
      try {
        url = new URL(target, "http://local");
      } catch {
        return send(res, 400, "Bad request");
      }
      let decoded: string | null = null;
      try {
        decoded = decodeURIComponent(rawPath);
      } catch {
        decoded = null;
      }
      const routePath = decoded ?? url.pathname;
      if (routePath === "/mcp") return await serveMcp(req, res);
      if (routePath === "/api" || routePath.startsWith("/api/")) return await api(req, res, url);
      if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method not allowed");
      return serveStatic(req, res, rawPath);
    } catch (e) {
      if (e instanceof SignedOut) { if (!res.headersSent) send(res, 401, { error: "sign in first" }); return; }
      // Only words that were written for the person are passed on.
      const told = e instanceof Unreadable ? { status: 400, error: e.message } : dbWords(e) ?? { status: 500, error: "something went wrong" };
      if (!res.headersSent) send(res, told.status, { error: told.error });
      // A full disk or a busy record is no fault in AGNTI, so its words are enough. Anything else says where it came from.
      if (!(e instanceof Unreadable)) console.error(told.status > 500 ? told.error : e);
    }
  });

  // T90-03: a request the HTTP parser itself refuses (a broken header, a request line too long)
  // never reaches the handler above, so Node would answer it bare. It gets the same guards as
  // every other reply, fixed words, and the connection is closed.
  server.on("clientError", (err: NodeJS.ErrnoException, socket) => {
    if (!socket.writable || socket.destroyed) return;
    const tooLarge = err.code === "HPE_HEADER_OVERFLOW";
    const body = JSON.stringify({ error: tooLarge ? "the request's headers are too large" : "the request could not be read" });
    const head = [
      tooLarge ? "HTTP/1.1 431 Request Header Fields Too Large" : "HTTP/1.1 400 Bad Request",
      ...Object.entries(SECURITY_HEADERS).map(([name, value]) => `${name}: ${value}`),
      "Cache-Control: no-store",
      "Content-Type: application/json; charset=utf-8",
      `Content-Length: ${Buffer.byteLength(body)}`,
      "Connection: close",
    ].join("\r\n");
    socket.end(`${head}\r\n\r\n${body}`);
  });

  return new Promise((ok) => {
    server.listen(opts.port ?? 4317, opts.host ?? "127.0.0.1", () => {
      const expiry = safely("Which approvals ran out could not be looked at", expireNow);
      expiry();
      approvalTimer = setInterval(expiry, 60_000);
      scheduleTimer = setInterval(runSchedules, opts.scheduleEveryMs ?? 60_000);
      // T53-13: the factory watch. Off unless phone notices are set up.
      // T80-01: it watches every factory there is, asked afresh at each reading, so a factory
      // added while the server runs is watched too. The notice names a kind only, as before.
      const watchFactories = () => createFactoriesWatch({
        list: () => listFactories(opts).factories
          .filter((factory) => factory.file !== null)
          .map((factory) => ({ name: factory.name, read: () => readFactoryStatus(factory.file) })),
        gate: (kind) => {
          const decision = noticeDecision(kind, new Date(now()));
          if (decision.action === "send") return "send";
          return decision.reason === "quiet-hours" ? "wait" : "drop";
        },
        send: (kind) => notify(kind, "/factory"),
      });
      // While no device gets notices nothing is watched, and the first reading after that is the starting point: no old news.
      let factoryWatch: ReturnType<typeof watchFactories> | null = null;
      const factoryTick = (): string[] => {
        if (!noticesOn()) { factoryWatch = null; return []; }
        factoryWatch ??= watchFactories();
        return factoryWatch.tick();
      };
      const watch = safely("The factory could not be looked at", factoryTick);
      watch();
      factoryTimer = setInterval(watch, opts.factoryWatchEveryMs ?? 60_000);
      // T81-01: the morning brief speaks first. From the brief hour, once a day, the fixed
      // notice "Your morning brief is ready" goes to the phone, and only when the brief has
      // something in it. Nothing from the record leaves the machine and no model is asked: the
      // brief itself is made when Today is opened, as before. Off unless phone notices are set up.
      // A restart during the morning starts from "already dealt with", so it never sends twice.
      briefNoticeDay = briefNoticeStart(new Date(now()), opts.briefNoticeHour);
      const briefTick = (): boolean => {
        const at = new Date(now());
        // Turned on later in the morning, notices begin with the next day's brief, as after a restart.
        if (!noticesOn()) { briefNoticeDay = briefNoticeStart(at, opts.briefNoticeHour); return false; }
        if (!briefNoticeDue(briefNoticeDay, at, opts.briefNoticeHour)) return false;
        const decision = noticeDecision("brief", at);
        const gate = decision.action === "send" ? "send" : decision.reason === "quiet-hours" ? "wait" : "drop";
        let hasLines = false;
        if (gate === "send") {
          try {
            // The very brief that Today shows: a promise that was done or moved to another day counts as it is there.
            const { status, body } = promiseBriefBody(store.db, at);
            if (status !== 200) return false;
            hasLines = (body as Brief).sections.some((section) => section.lines.length > 0);
          } catch {
            // A brief that cannot be made is not announced. Try again at the next minute.
            return false;
          }
        }
        const step = briefNoticeStep({ sentDay: briefNoticeDay, at, gate, hasLines, atHour: opts.briefNoticeHour });
        if (step.action === "none") return false;
        const dayBefore = briefNoticeDay;
        briefNoticeDay = step.day;
        if (step.action !== "send") return false;
        // The phone's service did not answer, or the line was not up yet: tried again at the next minute, until noon.
        notify("brief", undefined, () => { if (briefNoticeDay === step.day) briefNoticeDay = dayBefore; });
        return true;
      };
      briefTimer = setInterval(safely("The morning brief could not be looked at", briefTick), 60_000);
      keeperTimer = setInterval(() => { if (line.held === null) void keeper.daily().catch(() => { /* looked at again later */ }); }, 10 * 60_000);
      keeperTimer.unref();
      nightlyTimer = setInterval(() => { void nightly.tick().then(() => disk.tick()).catch((e: unknown) => { console.error(`The nightly copy of your notes was not made, and is tried again in an hour: ${dbWords(e)?.error ?? (e instanceof Error ? e.message : "not known why")}`); }); }, 60_000);
      nightlyTimer.unref();
      standingTimer = setInterval(safely("The standing jobs could not be looked at", () => { standing.tick(); builder.next(); }), opts.scheduleEveryMs ?? 60_000);
      builder.wake();
      standingTimer.unref();
      calendarReader.tick();
      calendarTimer = setInterval(safely("The calendars could not be looked at", () => calendarReader.tick()), opts.scheduleEveryMs ?? 60_000);
      calendarTimer.unref();
      if (opts.lookAhead === true && aiDeps.door.setUp) void aiDeps.door.look().then(() => plans.begin());
      if (opts.factsFrom !== undefined) {
        const look = (): void => { void facts.refresh(fetch, opts.factsFrom).then((newer) => { if (newer) console.log(`newer facts about the companies' plans: ${facts.built}`); }); };
        look();
        factsTimer = setInterval(look, 60 * 60_000);
        factsTimer.unref();
      }
      const tidyRecordings = safely("The recordings could not be looked at", () => { listener.silent(); listener.wake(); desk.next(); recordings.tidy(); });
      tidyRecordings();
      safely("The recordings could not be looked at", () => desk.resume())();
      recordingTimer = setInterval(tidyRecordings, opts.scheduleEveryMs ?? 60_000);
      recordingTimer.unref();
      mailReader.tick();
      mailTimer = setInterval(safely("The mailboxes could not be looked at", () => mailReader.tick()), opts.scheduleEveryMs ?? 60_000);
      mailTimer.unref();
      if (opts.link) startLink(opts.link);
      const a = server.address();
      const port = typeof a === "object" && a ? a.port : opts.port;
      if (origins.length === 0 && rpId === "localhost" && (opts.host === undefined || opts.host === "127.0.0.1" || opts.host === "localhost")) passkeyOrigins.push(`http://localhost:${port}`);
      ok({
        server, store, requestCounts, url: `http://${opts.host ?? "127.0.0.1"}:${port}`,
        expireNow,
        factoryTick,
        briefTick,
        close: () => new Promise<void>((done) => {
          try {
            standing.stop();
            builder.stop();
            compares.end();
            proof.stop();
            calendarReader.stop();
            mailReader.stop();
            desk.stop();
            phones.stop();
            for (const r of chat.running.values()) r.cut();
            chat.standing?.cut();
          } catch {
            // The start closes what could not be closed here.
          }
          linkStopping = true;
          scheduleStopping = true;
          if (linkTimer !== undefined) {
            clearInterval(linkTimer);
            linkTimer = undefined;
          }
          if (approvalTimer !== undefined) {
            clearInterval(approvalTimer);
            approvalTimer = undefined;
          }
          if (scheduleTimer !== undefined) {
            clearInterval(scheduleTimer);
            scheduleTimer = undefined;
          }
          if (factoryTimer !== undefined) {
            clearInterval(factoryTimer);
            factoryTimer = undefined;
          }
          clearInterval(keeperTimer);
          clearInterval(nightlyTimer);
          clearInterval(standingTimer);
          clearInterval(calendarTimer);
          clearInterval(factsTimer);
          clearInterval(mailTimer);
          clearInterval(recordingTimer);
          keeper.stop();
          if (briefTimer !== undefined) {
            clearInterval(briefTimer);
            briefTimer = undefined;
          }
          const finish = () => {
            deactivateSettingsDb(store.db);
            server.close(() => { store.close(); done(); });
            server.closeAllConnections();
          };
          void Promise.all([linkInFlight, listener.close(), desk.settled(), keeper.settled(), standing.settled(), builder.settled(), compares.settled(), proof.settled(), calendarReader.settled(), mailReader.settled(), downloads.stop(), phones.settled()]).then(finish, finish);
        }),
      });
    });
  });
}
