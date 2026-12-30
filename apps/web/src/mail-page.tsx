// Everybody who is waiting for an answer, by the day since when. The longest first.
import { useState } from "react";
import { ChevronLeft, CloudOff, Mail } from "lucide-react";
import { openAddress } from "./address.ts";
import { useNow } from "./calendar-day.tsx";
import { CUT, MAIL_ADD, MAIL_OFFER, NOBODY, WAITING_TITLE, byDay, timesWords } from "./mail-model.ts";
import type { Waiter } from "./mail-model.ts";
import { MailNotes, MailSheet, WaiterRow, usePutAway, useWaiting } from "./mail-waiting.tsx";
import { frontPanel } from "./panel-room.ts";
import { systemSectionHref } from "./system-hub-model.ts";
import { Button, Empty, ErrorState, Page, SkeletonRows, useShowSkeleton } from "./ui.tsx";

export function MailPage() {
  const now = useNow(), { online, view, lost, look } = useWaiting(null), { gone, put, toast } = usePutAway(look);
  const [open, setOpen] = useState<Waiter | null>(null);
  const skeleton = useShowSkeleton(view === null && lost === null && online);
  const days = byDay((view?.waiting ?? []).filter((w) => !gone.has(w.key)), now), reading = view?.mailboxes.every((b) => b.readAt === null && b.problem === null) ?? false;
  return (
    <Page title={WAITING_TITLE} over={<div className="-ml-4 -mt-2 flex"><Button look="quiet" icon={ChevronLeft} onClick={() => openAddress("/today")}>Today</Button></div>}>
      {view === null ? (
        lost !== null ? <ErrorState title="Your mail could not be read" reason={lost} onRetry={() => void look()} />
          : !online ? <Empty icon={CloudOff} title="You're offline">Your mail is shown when this device reaches AGNTI again.</Empty>
            : skeleton && <SkeletonRows rows={6} label="Loading your mail" />
      ) : view.mailboxes.length === 0 ? (
        <Empty icon={Mail} title="No mailbox yet" action={<Button onClick={() => openAddress(systemSectionHref("mail"))}>{MAIL_ADD}</Button>}>{MAIL_OFFER}</Empty>
      ) : (
        <div className="flex max-w-reading flex-col gap-6">
          {(!online || lost !== null) && <p role="status" className="text-md text-text-secondary">This may be out of date. AGNTI can't be reached now.</p>}
          <MailNotes view={view} now={now} />
          {view.cut && <p className="break-words text-sm text-text-secondary">{CUT}</p>}
          {days.length === 0 && (reading ? <p className="text-md text-text-secondary">AGNTI is reading your mail for the first time.</p> : <Empty icon={Mail} title={NOBODY}>AGNTI looks at the mail of the last 14 days, and leaves out lists, machines and mail you only got a copy of.</Empty>)}
          {days.map((day) => (
            <section key={day.key} aria-label={day.more === "" ? day.name : `${day.name}, ${day.more}`} className="min-w-0 border-t-2 border-text pt-3">
              <h2 className="flex flex-wrap items-baseline gap-x-2 text-md font-semibold text-text">{day.name}{day.more !== "" && <span className="font-normal text-text-secondary">{day.more}</span>}</h2>
              <ul className="mt-1">{day.waiting.map((w) => <WaiterRow key={w.key} w={w} when={timesWords(w.times)} online={online} selected={open?.key === w.key} onOpen={() => { setOpen(w); frontPanel(w.name); }} onAway={() => { void put(w.key); }} />)}</ul>
            </section>
          ))}
        </div>
      )}
      <MailSheet waiter={open} online={online} onClose={() => setOpen(null)} onAway={(key) => { setOpen(null); void put(key); }} />
      {toast}
    </Page>
  );
}
