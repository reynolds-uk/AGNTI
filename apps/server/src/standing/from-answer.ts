// An answer in Chat that is to be asked again by itself: what a standing job can take from it, what it had to go on that the
// job will not have, and whether it can stand as the first thing the job wrote.
import type { RecordStore } from "../record/record.ts";
import type { ChatState } from "../chat/route.ts";
import { keptFor } from "../chat/route.ts";
import { closedTurns, wasSaid } from "../chat/conversations.ts";
import type { Turn } from "../chat/conversations.ts";
import { daysAndMail, questionOf } from "../chat/second.ts";
import type { Told } from "../chat/second.ts";
import { LOCAL_NAME } from "../ais/answerer.ts";
import type { Answerer, Chosen } from "../ais/answerer.ts";

export interface AnswerDeps { store: RecordStore; chat: ChatState; named: (id: string) => Chosen }
export interface AnswerPlace { chatId: string; turnId: number }

/** What a job with this AI is told of the owner's days and mail, by name. The same is asked when the job runs. */
function toldNow(chat: ChatState, by: Answerer): string[] {
  const now = new Date();
  return [...chat.calendar?.(by.outside, now)?.ids ?? [], ...(by.loose === true ? [] : chat.mail?.(by.outside, now)?.ids ?? []), ...chat.recorded?.(by.loose === true) ?? []];
}

/** What it was told of the owner's days and mail that a job would not be told. */
function gone(d: AnswerDeps, turn: Turn): Told[] {
  const by = d.named(turn.by.id);
  const now = by.ok ? toldNow(d.chat, by.answerer) : [];
  return daysAndMail({ calendars: turn.calendars.filter((id) => !now.includes(id)) });
}

/**
 * The answer, when it is what the job would have written: the same words to the same AI in the same place, with nothing beside
 * them that the job will not have. Anything less and the job writes its own first answer.
 */
export function firstOfJob(d: AnswerDeps, at: AnswerPlace, job: { ask: string; web: boolean; projectId: number | null; ai: string }): Turn | null {
  const turns = keptFor(d.chat, d.store).turns(at.chatId);
  const turn = turns.find((t) => t.id === at.turnId);
  if (turn === undefined || turn.state !== "done" || !wasSaid(turn)) return null;
  if (turn.asked !== job.ask || turn.by.id !== job.ai || (turn.by.web === true) !== job.web || turn.projectId !== job.projectId) return null;
  // A job has no mail, no event and no code beside its question.
  if (turn.by.code === true || turn.picked !== null || turn.files.length > 0 || turn.earlier.length > 0 || (!job.web && !turn.by.notes)) return null;
  const by = d.named(job.ai);
  // Behind one name another model can answer by now, and that one is not shown what this one said.
  if (!by.ok || by.answerer.model !== turn.by.model) return null;
  return gone(d, turn).length > 0 || closedTurns(d.store, turns).has(turn.id) ? null : turn;
}

/** What the sheet is filled in with, or null when the answer is not there any more. */
export function fromAnswer(d: AnswerDeps, at: AnswerPlace): Record<string, unknown> | null {
  const turns = keptFor(d.chat, d.store).turns(at.chatId);
  const turn = turns.find((t) => t.id === at.turnId);
  if (turn === undefined || !wasSaid(turn)) return null;
  const project = turn.projectId === null ? null : d.store.getProject(turn.projectId);
  const web = turn.by.web === true;
  const before = turns.filter((t) => questionOf(t) < questionOf(turn));
  // Only when it stands right before, and this AI was asked it in the same way: what one AI was asked is not passed to another,
  // and what was asked of the notes does not go to the web.
  const first = new Set(before.map(questionOf)).size === 1
    ? before.find((t) => wasSaid(t) && t.by.id === turn.by.id && t.projectId === turn.projectId && (t.by.web === true) === web && t.files.length === 0 && t.picked === null) : undefined;
  return {
    ...at, ask: turn.asked, project: project ? { id: project.id, name: project.name } : null, ai: turn.by.id, aiName: turn.by.name || LOCAL_NAME, web,
    follows: before.length > 0, first: first?.asked ?? null, files: turn.files.map((f) => f.name), told: gone(d, turn), earlier: turn.earlier.length > 0,
    counts: firstOfJob(d, at, { ask: turn.asked, web, projectId: turn.projectId, ai: turn.by.id }) !== null,
  };
}
