// The mailboxes under System: the list, connecting one with an app password, and one of them on its own: how it was read, who may see
// it, and taking it away.
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ChevronRight, CloudOff, Mail, Plus } from "lucide-react";
import { openAddress } from "./address.ts";
import { ChoiceRow, Choices, Part, Wrong, useWork } from "./ais-parts.tsx";
import { api } from "./api.ts";
import { SEE_ALLOWED, SEE_HERE, readWords } from "./calendar-model.ts";
import { beginsHere, begun } from "./begin.ts";
import * as M from "./mail-model.ts";
import type { FoundMail, MailboxRow, MailboxesView } from "./mail-model.ts";
import { Dialog, Sheet } from "./overlays.tsx";
import { frontPanel } from "./panel-room.ts";
import { SYSTEM_OFFLINE_BODY, SYSTEM_OFFLINE_TITLE } from "./system-model.ts";
import { Button, Empty, ErrorState, Field, ListGroup, ListRow, SkeletonRows, cx, useOnline, useShowSkeleton } from "./ui.tsx";

const LOOK_MS = 30_000;
/** While one is being read. */
const SOON_MS = 3_000;
const CHEVRON = <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />;

/** Where the most used ones make an app password, and the ones that let no program in. */
function Where({ view }: { view: Pick<MailboxesView, "where" | "notPossible"> }) {
  return (
    <div className="flex flex-col gap-4">
      <dl className="flex flex-col gap-4">
        {view.where.map((w) => <div key={w.name}><dt className="text-md font-medium text-text">{w.name}</dt><dd className="mt-0.5 break-words text-md text-text-secondary lg:text-sm">{w.line}</dd></div>)}
      </dl>
      <p className="break-words text-md text-text-secondary lg:text-sm">{view.notPossible}</p>
    </div>
  );
}

const SECRET = { type: "password", autoComplete: "off", autoCapitalize: "none", autoCorrect: "off", spellCheck: false, maxLength: 500 } as const;

function AddSheet({ open, view, onClose, onView, onMade }: { open: boolean; view: MailboxesView; onClose: () => void; onView: (v: MailboxesView) => void; onMade: (id: string) => void }) {
  const { doing, wrong, run, setWrong } = useWork();
  const [address, setAddress] = useState(""), [password, setPassword] = useState("");
  const [host, setHost] = useState(""), [port, setPort] = useState("993"), [user, setUser] = useState("");
  /** The port and the name are asked for only when somebody needs them. */
  const [other, setOther] = useState(false);
  const [known, setKnown] = useState<(FoundMail & { of: string }) | null>(null);
  useEffect(() => { if (open) { setAddress(""); setPassword(""); setHost(""); setPort("993"); setUser(""); setOther(false); setKnown(null); setWrong(null); } }, [open]);
  const typed = address.trim(), now = known?.of === typed ? known : null;
  const unknown = now !== null && now.found === null && now.refused === null;
  /** Who keeps the mail of this address. Asked as soon as it is typed, so that the rest of the form fits it. */
  const find = async (): Promise<void> => { if (typed === "" || now !== null) return; const f = await api.mailboxFind(typed); setKnown({ ...f, of: typed }); };
  const add = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (doing !== null || now?.refused) return;
    if (typed === "") { setWrong("Type your mail address."); return; }
    if (now === null) { await run("find", find); return; }
    if (unknown && host.trim() === "") { setWrong("Type the name of your mail server."); return; }
    if (password.trim() === "") { setWrong("Type the app password."); return; }
    await run("add", async () => { const v = await api.mailboxAdd({ address: typed, password, ...(unknown ? { host: host.trim(), port: port.trim(), user: user.trim() } : { keeper: now.found?.name }) }); setPassword(""); onView(v); if (v.made !== null) onMade(v.made); }).then(async (ok) => {
      // Who keeps it may be another by now, and then the form says so.
      if (!ok && now.found !== null) await api.mailboxFind(typed).then((f) => setKnown({ ...f, of: typed })).catch(() => { /* what is shown stays */ });
    });
  };
  const change = (set: (v: string) => void) => (e: { target: { value: string } }): void => { set(e.target.value); setWrong(null); };
  return (
    <Sheet open={open} title={M.MAIL_ADD} onClose={onClose}>
      <form onSubmit={(e) => void add(e)} className="flex flex-col gap-6">
        <Field label="Your mail address" value={address} type="email" inputMode="email" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={254}
          onChange={change(setAddress)} onBlur={() => { if (doing === null && typed.includes("@")) void run("find", find); }} hint={now?.found ? `${now.found.name} keeps it.` : undefined} />
        {now?.refused ? <Wrong words={now.refused} /> : (
          <>
            {unknown && <Field label="Mail server" value={host} inputMode="url" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="imap.example.com" maxLength={253} onChange={change(setHost)} hint={M.SERVER_HINT} />}
            <Field label="App password" {...SECRET} value={password} onChange={change(setPassword)} hint={M.PASSWORD_HINT} />
            {unknown && !other && <div className="-ml-5 -mt-3 lg:-ml-4"><Button look="quiet" onClick={() => setOther(true)}>Another port or name</Button></div>}
            {unknown && other && (
              <>
                <Field label="Port" value={port} inputMode="numeric" autoComplete="off" maxLength={5} onChange={change(setPort)} hint="993 almost everywhere." />
                <Field label="Name to sign in with" value={user} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={254} onChange={change(setUser)} hint="Leave it empty if it is your mail address." />
              </>
            )}
          </>
        )}
        <div className="flex flex-col gap-3">
          {wrong !== null && <Wrong words={wrong} />}
          {!now?.refused && <Button type="submit" wide waiting={doing === "add"}>Connect it</Button>}
          {doing === "add" && <p role="status" className="text-sm text-text-secondary">Signing in. This can take a minute.</p>}
        </div>
        {now?.found ? <Part title="Where to make an app password"><p className="break-words text-md text-text-secondary lg:text-sm">{now.found.line}</p></Part> : !now?.refused && <Part title="Where to make an app password"><Where view={view} /></Part>}
      </form>
    </Sheet>
  );
}

function OneSheet({ one, allowed, notTold, online, onClose, onView }: { one: MailboxRow | null; allowed: readonly string[]; notTold: readonly string[]; online: boolean; onClose: () => void; onView: (v: MailboxesView) => void }) {
  const { doing, wrong, run, setWrong } = useWork();
  const [asking, setAsking] = useState<"share" | "away" | null>(null);
  const [password, setPassword] = useState("");
  useEffect(() => { setAsking(null); setPassword(""); setWrong(null); }, [one?.id]);
  if (one === null) return <Sheet open={false} title="" onClose={onClose}>{null}</Sheet>;
  const read = readWords(one, new Date()), reading = one.reading || doing === "read", why = online ? undefined : "You are offline";
  const act = (what: string, call: () => Promise<MailboxesView>): Promise<boolean> => run(what, async () => { onView(await call()); });
  return (
    <>
      <Sheet open title={one.address} onClose={onClose}
        footer={one.wantsPassword ? undefined : <Button look="secondary" wide waiting={reading} disabled={!online} why={why} onClick={() => void act("read", () => api.mailboxRead(one.id))}>Read it now</Button>}>
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <p role="status" className={cx("break-words text-md", read.bad ? "text-danger" : "text-text")}>{one.reading && !read.bad ? "Reading it now." : read.words}</p>
            {one.more && !read.bad && <p className="break-words text-md text-text-secondary">Some of its mails are still being fetched.</p>}
            {one.noSent && <p className="break-words text-md text-text-secondary">{M.NO_SENT}</p>}
            <p className="break-words text-sm text-text-tertiary">From {one.host}.{!one.wantsPassword && " AGNTI looks again every 10 minutes."}</p>
            {wrong !== null && <Wrong words={wrong} />}
          </div>
          {one.wantsPassword && (
            <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (password.trim() !== "") void act("password", () => api.mailboxChange(one.id, { password })).then((ok) => { if (ok) setPassword(""); }); }}>
              <Field label="New app password" {...SECRET} value={password} onChange={(e) => { setPassword(e.target.value); setWrong(null); }} hint={M.PASSWORD_HINT} />
              <div className="flex"><Button type="submit" waiting={doing === "password"} disabled={!online || password.trim() === ""} why={why}>Sign in with it</Button></div>
            </form>
          )}
          <Part title="Who may see it">
            <Choices label="Who may see it">
              <ChoiceRow on={!one.shared} waiting={doing === "private"} title={SEE_HERE} onPick={() => { if (one.shared) void act("private", () => api.mailboxChange(one.id, { shared: false })); }} />
              <ChoiceRow on={one.shared} waiting={doing === "share"} title={SEE_ALLOWED} onPick={() => { if (!one.shared) setAsking("share"); }} />
            </Choices>
            <p className="text-md text-text-secondary lg:text-sm">{M.mailSeenWords(one.shared, allowed, notTold)}</p>
          </Part>
          <div className="-ml-5 lg:-ml-4"><Button look="danger-quiet" waiting={doing === "away"} disabled={!online} why={why} onClick={() => setAsking("away")}>Take it away</Button></div>
        </div>
      </Sheet>
      {/* Beside the sheet and not inside it: Esc on a question closes the question alone. */}
      <Dialog open={asking === "share"} title={`Let the AIs you allowed see ${one.address}?`} body={M.mailShareBody(allowed)} action="Let them see it" cancel="Keep it private"
        onCancel={() => setAsking(null)} onAction={() => { setAsking(null); void act("share", () => api.mailboxChange(one.id, { shared: true })); }} />
      <Dialog open={asking === "away"} danger title={`Take ${one.address} away?`} action="Take it away" cancel="Keep it"
        body="Its app password and all that was read from it are taken off AGNTI's computer. Your mail itself stays as it is. What an AI said about it stays in Chat."
        onCancel={() => setAsking(null)} onAction={() => { setAsking(null); void act("away", () => api.mailboxAway(one.id)).then((ok) => { if (ok) onClose(); }); }} />
    </>
  );
}

export function MailboxesScreen() {
  const online = useOnline();
  const [view, setView] = useState<MailboxesView | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [adding, setAdding] = useState(() => beginsHere("mail"));
  useEffect(begun, []);
  const [chosen, setChosen] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const look = (): void => { void api.mailboxes().then((v) => { if (live.current) { setView(v); setLost(null); } }).catch((e: unknown) => { if (live.current) setLost(e instanceof Error && e.message !== "" ? e.message : "Your mailboxes could not be read. Try again."); }); };
  const busy = view?.mailboxes.some((b) => b.reading) ?? false;
  useEffect(() => { if (online) look(); }, [online]);
  useEffect(() => {
    if (!online) return;
    const timer = setInterval(() => { if (!document.hidden) look(); }, busy ? SOON_MS : LOOK_MS);
    return () => clearInterval(timer);
  }, [online, busy]);
  const skeleton = useShowSkeleton(view === null && lost === null && online);
  if (view === null) {
    if (!online) return <Empty icon={CloudOff} title={SYSTEM_OFFLINE_TITLE}>{SYSTEM_OFFLINE_BODY}</Empty>;
    return lost !== null ? <ErrorState title="Couldn't load your mailboxes" reason={lost} onRetry={look} /> : skeleton ? <SkeletonRows rows={3} label="Loading your mailboxes" /> : null;
  }
  const begin = (): void => { setChosen(null); setAdding(true); frontPanel(M.MAIL_ADD); };
  const full = view.mailboxes.length >= view.most;
  const why = !online ? "You are offline" : view.damaged ? "The list can't be read" : full ? `There can be ${view.most} mailboxes` : undefined;
  const add = <Button icon={Plus} look={view.mailboxes.length === 0 ? "primary" : "secondary"} disabled={why !== undefined} why={why} onClick={begin}>{M.MAIL_ADD}</Button>;
  return (
    <div className="flex min-w-0 flex-col gap-8">
      {view.damaged && <p role="alert" className="rounded-card border border-border bg-attention-bg px-4 py-3 text-md text-text">{M.MAIL_DAMAGED}</p>}
      {view.mailboxes.length === 0 ? (
        <>
          <div className="flex flex-col items-start gap-5"><div className="flex max-w-reading flex-col gap-2"><p className="text-lg text-text">{M.MAIL_OFFER_FIRST}</p><p className="text-md text-text-secondary">{M.MAIL_OFFER_REST}</p></div>{add}</div>
          <Part title="Where to make an app password"><Where view={view} /></Part>
        </>
      ) : (
        <>
          <ListGroup label={M.MAIL_TITLE}>
            {view.mailboxes.map((b) => {
              const read = readWords(b, new Date());
              return (
                <ListRow key={b.id} title={b.address} line={<span className={cx("break-words", read.bad && "text-danger")}>{b.reading ? "Reading it now." : read.words}</span>} leading={<Mail aria-hidden className="size-5" strokeWidth={1.75} />}
                  trailing={CHEVRON} selected={chosen === b.id} onClick={() => { setAdding(false); setChosen(b.id); frontPanel(b.address); }} />
              );
            })}
          </ListGroup>
          <div className="flex flex-wrap gap-2"><Button onClick={() => openAddress(M.MAIL_PATH)}>See who is waiting</Button>{add}</div>
        </>
      )}
      <AddSheet open={adding} view={view} onClose={() => setAdding(false)} onView={setView} onMade={(id) => { setAdding(false); setChosen(id); }} />
      <OneSheet one={view.mailboxes.find((b) => b.id === chosen) ?? null} allowed={view.allowed} notTold={view.notTold} online={online} onClose={() => setChosen(null)} onView={setView} />
    </div>
  );
}
