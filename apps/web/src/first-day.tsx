// The start on Today: a welcome on a new record, then a short list that ticks itself, then one line, then nothing.
import { beginAt } from "./begin.ts";
import { useEffect, useRef, useState } from "react";
import { openAddress } from "./address.ts";
import { getFirstDay } from "./first-day-api.ts";
import { chatGuide, fetchChatStatus } from "./chat-status.ts";
import { chatsApi } from "./chats-api.ts";
import { getSystem } from "./system-api.ts";
import { passkeysAvailable } from "./passkey.ts";
import { useSample } from "./sample.tsx";
import { StartRows } from "./start-rows.tsx";
import { START_PATH, START_TITLE } from "./start-model.ts";
import { systemSectionHref } from "./system-hub-model.ts";
import { Button, SectionHeader, useOnline } from "./ui.tsx";
import {
  FIRST_DAY_DONE_LINE,
  FIRST_DAY_HIDDEN,
  FIRST_DAY_HIDE_LABEL,
  FIRST_DAY_LINE,
  FIRST_DAY_TITLE,
  FIRST_DAY_WELCOME,
  deviceAskedQuestion,
  firstDayRows,
  firstDayUntouched,
  firstDayWelcome,
  readFirstDayKept,
  rememberFirstDayDone,
  writeFirstDayHidden,
} from "./first-day-model.ts";
import type { StartGo } from "./start-rows.tsx";
import type { FirstDayAbilities, FirstDayFacts, FirstDayRow, FirstDayWelcome } from "./first-day-model.ts";

export interface FirstDay {
  state: FirstDayWelcome;
  /** False until the server has answered once, so no step is shown open and then ticked. */
  ready: boolean;
  rows: FirstDayRow[];
  untouched: boolean;
  /** Whether an AI answers in Chat, or null until that is known. */
  answers: boolean | null;
  hide: () => void;
}

/** Whether a chat model answers: asked once, as Chat asks it, and only while the start is showing. */
async function modelAnswers(): Promise<boolean | null> {
  const status = await fetchChatStatus();
  if (status.on === "unknown") return null;
  const reachable = status.on ? await getSystem().then((reply) => reply.status.chatModel.reachable).catch(() => null) : null;
  return chatGuide({ online: true, status, modelReachable: reachable, record: "unknown" }).model === null;
}

/** What the start shows, from the server's facts and this device's. `given` stands in for both in the gallery. */
export function useFirstDay({ now, refreshKey = 0, given, hasCalendar }: {
  now: Date;
  /** Whether a calendar is connected, once that is known. */
  hasCalendar?: boolean;
  /** Changes when a note was kept, notes were brought in or a passkey was set up. */
  refreshKey?: number;
  given?: (FirstDayFacts & FirstDayAbilities) | null;
}): FirstDay {
  const online = useOnline();
  const [reply, setReply] = useState<FirstDayFacts | null>(null);
  const [ready, setReady] = useState(given !== undefined);
  const [able, setAble] = useState<FirstDayAbilities>({});
  const [askedThere, setAskedThere] = useState(false);
  const [kept, setKept] = useState<string | null>(() => readFirstDayKept());
  const request = useRef(0);
  const asked = deviceAskedQuestion();
  const facts: FirstDayFacts = { ...given, ...reply, ...(asked || askedThere ? { hasAsked: true } : {}), ...(hasCalendar === undefined ? {} : { hasCalendar }) };
  const state = given === null ? "hidden" : firstDayWelcome(facts, kept, now);
  const rows = firstDayRows(facts, { ...able, ...given });

  // Only the newest reply may change the steps; one that is missing or malformed leaves them as they are.
  useEffect(() => {
    const mine = ++request.current;
    void getFirstDay().then((next) => {
      if (mine !== request.current) return;
      // Without an answer the start stays away: it would greet somebody who has been here for months.
      if (next === null) return;
      setReply(next);
      setReady(true);
    });
    return () => { request.current += 1; };
  }, [refreshKey, online]);

  const showing = state === "rows";
  useEffect(() => {
    if (!showing || !online || given !== undefined) return;
    let live = true;
    void modelAnswers().then((canAsk) => { if (live) setAble((before) => ({ ...before, canAsk })); });
    // A question asked on the phone is not asked for again on the desk.
    if (!asked) void chatsApi.list().then((l) => { if (live && l.chats.length > 0) setAskedThere(true); }).catch(() => { /* the step stays open */ });
    void passkeysAvailable().then((canUsePasskey) => { if (live) setAble((before) => ({ ...before, canUsePasskey })); });
    return () => { live = false; };
  }, [showing, online, given]);

  useEffect(() => {
    if (state !== "done") return;
    rememberFirstDayDone(now);
    setKept(readFirstDayKept());
  }, [state]);

  const hide = () => {
    writeFirstDayHidden();
    setKept(FIRST_DAY_HIDDEN);
  };
  return { state, ready, rows, untouched: firstDayUntouched(facts), answers: given?.canAsk ?? able.canAsk ?? null, hide };
}

export function FirstDaySection({ start, onStart }: { start: FirstDay; onStart?: (go: StartGo) => void }) {
  const sample = useSample();
  if (start.state === "hidden" || !start.ready) return null;
  const hide = <Button look="quiet" onClick={start.hide}>{FIRST_DAY_HIDE_LABEL}</Button>;
  if (start.state === "done") {
    return (
      <section aria-label={FIRST_DAY_TITLE} className="flex max-w-reading flex-wrap items-center justify-between gap-3 border-t border-border py-2 [&>button]:-mr-5 lg:[&>button]:-mr-4">
        <p role="status" className="min-w-0 flex-1 break-words text-md text-text-secondary">{FIRST_DAY_DONE_LINE}</p>
        {hide}
      </section>
    );
  }
  const title = start.untouched ? FIRST_DAY_WELCOME : FIRST_DAY_TITLE;
  return (
    <section aria-label={title} className="max-w-reading">
      {start.untouched ? (
        <>
          <h2 className="text-lg">{title}</h2>
          <p className="mb-4 mt-1 break-words text-md text-text-secondary">{FIRST_DAY_LINE}</p>
          {/* With an AI that answers, the set-up was done, and the steps under this say what comes next. */}
          {start.answers === false && <div className="mb-4"><Button look="primary" onClick={() => openAddress(START_PATH)}>{START_TITLE}</Button></div>}
        </>
      ) : <SectionHeader title={title} />}
      <StartRows label={title} rows={!start.untouched || start.answers ? start.rows : start.answers === null ? [] : start.rows.filter((r) => r.key === "sample")} sample={sample} onGo={(go) => {
        if (go === "chat") openAddress("/chat");
        else if (go === "system") openAddress(systemSectionHref("ais"));
        else if (go === "calendar") beginAt("account");
        else onStart?.(go);
      }} />
      <div className="-ml-5 mt-1 lg:-ml-4">{hide}</div>
    </section>
  );
}
