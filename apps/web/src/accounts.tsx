// "Mail and calendars" under System: each account with its mailbox and its calendars, and the calendars that were added by an address.
import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronRight, CloudOff, Mail, Plus } from "lucide-react";
import { Wrong, useWork } from "./ais-parts.tsx";
import { api } from "./api.ts";
import { beginsHere, begun } from "./begin.ts";
import { BY_ADDRESS, CALENDARS_DAMAGED, readWords } from "./calendar-model.ts";
import type { CalendarRow, CalendarsView } from "./calendar-model.ts";
import { AddByAddress, CalendarSheet } from "./calendars.tsx";
import { ConnectAccount } from "./connect-account.tsx";
import { useKeptPage } from "./kept-page.ts";
import { MAIL_ADD, MAIL_DAMAGED, accountsOf } from "./mail-model.ts";
import type { MailboxesView } from "./mail-model.ts";
import { MailboxSheet } from "./mailboxes.tsx";
import { frontPanel } from "./panel-room.ts";
import { SYSTEM_OFFLINE_BODY, SYSTEM_OFFLINE_TITLE } from "./system-model.ts";
import { Button, Empty, ErrorState, ListGroup, ListRow, SectionHeader, SkeletonRows, cx, useOnline, useShowSkeleton } from "./ui.tsx";

const LOOK_MS = 30_000;
/** While one is being read. */
const SOON_MS = 3_000;
const CHEVRON = <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />;
type Adding = "account" | "address" | null;

export function AccountsScreen() {
  const online = useOnline();
  const [mail, setMail] = useKeptPage<MailboxesView>("mailboxes"), [calendars, setCalendars] = useKeptPage<CalendarsView>("calendars");
  const [lost, setLost] = useState<string | null>(null);
  const [adding, setAdding] = useState<Adding>(() => (beginsHere("account") ? "account" : beginsHere("address") ? "address" : null));
  const [chosen, setChosen] = useState<string | null>(null);
  const { doing, wrong, run } = useWork();
  useEffect(begun, []);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const look = (): void => { void Promise.all([api.mailboxes(), api.calendars()]).then(([m, c]) => { if (live.current) { setMail(m); setCalendars(c); setLost(null); } }).catch((e: unknown) => { if (live.current) setLost(e instanceof Error && e.message !== "" ? e.message : "Your accounts could not be read. Try again."); }); };
  const busy = (mail?.mailboxes.some((b) => b.reading) ?? false) || (calendars?.calendars.some((c) => c.reading) ?? false);
  useEffect(() => { if (online) look(); }, [online]);
  useEffect(() => {
    if (!online) return;
    const timer = setInterval(() => { if (!document.hidden) look(); }, busy ? SOON_MS : LOOK_MS);
    return () => clearInterval(timer);
  }, [online, busy]);
  const skeleton = useShowSkeleton(mail === null && lost === null && online);
  if (mail === null || calendars === null) {
    if (!online) return <Empty icon={CloudOff} title={SYSTEM_OFFLINE_TITLE}>{SYSTEM_OFFLINE_BODY}</Empty>;
    return lost !== null ? <ErrorState title="Couldn't load your accounts" reason={lost} onRetry={look} /> : skeleton ? <SkeletonRows rows={3} label="Loading your accounts" /> : null;
  }
  const begin = (what: "account" | "address"): void => { setChosen(null); setAdding(what); frontPanel(what === "account" ? MAIL_ADD : BY_ADDRESS); };
  const open = (id: string, title: string): void => { setAdding(null); setChosen(id); frontPanel(title); };
  const bring = (id: string): void => { void run(id, async () => { const { brought } = await api.mailboxCalendars(id); look(); if (brought?.problem != null) throw new Error(brought.problem); }); };
  const { accounts, apart } = accountsOf(mail.mailboxes, calendars.calendars);
  const none = accounts.length === 0 && apart.length === 0, offline = online ? undefined : "You are offline";
  const whyMail = offline ?? (mail.damaged ? "The list can't be read" : mail.mailboxes.length >= mail.most ? `There can be ${mail.most} accounts` : undefined);
  const whyCalendar = offline ?? (calendars.damaged ? "The list can't be read" : calendars.calendars.length >= calendars.most ? `There can be ${calendars.most} calendars` : undefined);
  const row = (one: { id: string; reading: boolean; readAt: string | null; problem: string | null }, title: string, icon: typeof Mail) => {
    const read = readWords(one, new Date()), Icon = icon;
    return <ListRow key={one.id} title={title} line={<span className={cx("break-words", read.bad && "text-danger")}>{one.reading ? "Reading it now." : read.words}</span>} leading={<Icon aria-hidden className="size-5" strokeWidth={1.75} />} trailing={CHEVRON} selected={chosen === one.id} onClick={() => open(one.id, title)} />;
  };
  const calendar = (c: CalendarRow) => row(c, c.name, CalendarDays);
  return (
    <div className="flex min-w-0 flex-col gap-10">
      {(mail.damaged || calendars.damaged) && <p role="alert" className="rounded-card border border-border bg-attention-bg px-4 py-3 text-md text-text">{mail.damaged ? MAIL_DAMAGED : CALENDARS_DAMAGED}</p>}
      {none && (
        <div className="flex max-w-reading flex-col gap-2">
          <p className="text-lg text-text">Connect an account, and Today shows your day and who is waiting for an answer from you.</p>
          <p className="text-md text-text-secondary">AGNTI can only read. It never sends, answers, moves or deletes anything, and never marks a mail as read.</p>
        </div>
      )}
      {accounts.map(({ box, its }) => (
        <section key={box.id} aria-label={box.address} className="flex min-w-0 flex-col">
          <SectionHeader title={box.address} />
          <ListGroup label={box.address}>{row(box, "Mail", Mail)}{its.map(calendar)}</ListGroup>
          {box.calendars === 0 && !box.wantsPassword && <div className="mt-3"><Button look="secondary" waiting={doing === box.id} disabled={whyCalendar !== undefined} why={whyCalendar} onClick={() => bring(box.id)}>Bring in its calendars</Button></div>}
        </section>
      ))}
      {apart.length > 0 && <section aria-label="Calendars by their address" className="flex min-w-0 flex-col"><SectionHeader title="Calendars by their address" /><ListGroup label="Calendars by their address">{apart.map(calendar)}</ListGroup></section>}
      <div className="flex flex-col items-start gap-3">
        <div className="flex flex-wrap gap-2">
          <Button icon={Plus} look={none ? "primary" : "secondary"} disabled={whyMail !== undefined} why={whyMail} onClick={() => begin("account")}>{MAIL_ADD}</Button>
          <Button look="quiet" disabled={whyCalendar !== undefined} why={whyCalendar} onClick={() => begin("address")}>{BY_ADDRESS}</Button>
        </div>
        {wrong !== null && <Wrong words={wrong} />}
      </div>
      <ConnectAccount open={adding === "account"} onClose={() => { setAdding(null); look(); }} onView={look} onAddress={() => begin("address")} />
      <AddByAddress open={adding === "address"} where={calendars.where} onClose={() => setAdding(null)} onView={setCalendars} onMade={(id) => { setAdding(null); setChosen(id); }} />
      <MailboxSheet one={mail.mailboxes.find((b) => b.id === chosen) ?? null} allowed={mail.allowed} notTold={mail.notTold} online={online} onClose={() => setChosen(null)} onView={(v) => { setMail(v); look(); }} />
      <CalendarSheet one={calendars.calendars.find((c) => c.id === chosen) ?? null} allowed={calendars.allowed} online={online} onClose={() => setChosen(null)} onView={setCalendars} />
    </div>
  );
}
