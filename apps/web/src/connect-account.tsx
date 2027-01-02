// Connects an account in two steps: its address, and a password made for AGNTI alone. The mail and the calendars of that account come
// with it. It opens from Your mail and from Your calendars, and is the same in both.
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Check } from "lucide-react";
import { siteWords } from "./ais-model.ts";
import { ChoiceRow, Choices, PageButton, Part, Step, TextLink, Wrong, useWork } from "./ais-parts.tsx";
import { api } from "./api.ts";
import { BY_ADDRESS, SEE_ALLOWED, SEE_HERE } from "./calendar-model.ts";
import * as M from "./mail-model.ts";
import type { FoundMail, MailboxesView } from "./mail-model.ts";
import { Sheet } from "./overlays.tsx";
import { Button, Field } from "./ui.tsx";

const SECRET = { type: "password", autoComplete: "off", autoCapitalize: "none", autoCorrect: "off", spellCheck: false, maxLength: 500 } as const;
const PLAIN = { autoComplete: "off", autoCapitalize: "none", autoCorrect: "off", spellCheck: false } as const;
const QUIET = "break-words text-md text-text-secondary lg:text-sm";

/** What is there now, for whoever has just connected it. */
function Connected({ address, view, onAddress, onClose }: { address: string; view: MailboxesView; onAddress: () => void; onClose: () => void }) {
  const { doing, wrong, run } = useWork();
  /** Asked once, here, so that nobody has to find out later why an AI knows nothing of the mail. */
  const [shared, setShared] = useState(false);
  const share = (next: boolean): void => { const id = view.made; if (id !== null && next !== shared) void run(String(next), async () => { await api.mailboxChange(id, { shared: next }); setShared(next); }); };
  const brought = M.broughtWords(view.brought), none = view.brought === null || view.brought.problem !== null;
  return (
    <div className="flex flex-col gap-6">
      <div role="status" className="flex flex-col gap-3">
        <p className="flex items-start gap-2 text-md font-medium text-text"><Check aria-hidden className="mt-0.5 size-5 shrink-0" strokeWidth={1.75} /><span className="min-w-0 break-words">{address} is connected.</span></p>
        <p className="text-md text-text-secondary">Its mail is being read now. Today then shows who waits for an answer from you.</p>
        {brought !== null && <p className="break-words text-md text-text-secondary">{brought}</p>}
      </div>
      {view.made !== null && view.allowed.length > 0 && (
        <Part title="Who may see it">
          <Choices label="Who may see it">
            <ChoiceRow on={!shared} waiting={doing === "false"} title={SEE_HERE} onPick={() => share(false)} />
            <ChoiceRow on={shared} waiting={doing === "true"} title={SEE_ALLOWED} line={view.allowed.join(", ")} onPick={() => share(true)} />
          </Choices>
          <p className={QUIET}>{M.SHARE_SHORT}</p>
          {wrong !== null && <Wrong words={wrong} />}
        </Part>
      )}
      <div className="flex flex-wrap gap-2"><Button onClick={onClose}>Done</Button>{none && <Button look="secondary" onClick={onAddress}>{BY_ADDRESS}</Button>}</div>
    </div>
  );
}

export function ConnectAccount({ open, onClose, onView, onAddress }: { open: boolean; onClose: () => void; onView: (v: MailboxesView) => void; /** To add a calendar by its private address instead. */ onAddress: () => void }) {
  const { doing, wrong, run, setWrong } = useWork();
  const [address, setAddress] = useState(""), [password, setPassword] = useState("");
  const [host, setHost] = useState(""), [port, setPort] = useState("993"), [user, setUser] = useState("");
  /** The port and the name are asked for only when somebody needs them. */
  const [other, setOther] = useState(false);
  const [known, setKnown] = useState<(FoundMail & { of: string }) | null>(null);
  const [made, setMade] = useState<MailboxesView | null>(null);
  /** The one it was opened for. What comes back after it was closed is not shown in the next. */
  const turn = useRef(0);
  useEffect(() => { turn.current++; if (open) { setAddress(""); setPassword(""); setHost(""); setPort("993"); setUser(""); setOther(false); setKnown(null); setMade(null); setWrong(null); } }, [open]);
  const keeper = known?.found ?? null;

  const find = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    const typed = address.trim(), mine = turn.current;
    if (doing !== null) return;
    if (typed === "") { setWrong("Type your mail address."); return; }
    await run("find", async () => { const f = await api.mailboxFind(typed); if (turn.current === mine) setKnown({ ...f, of: typed }); });
  };
  const connect = async (secret: string): Promise<void> => {
    if (doing !== null || known === null) return;
    if (keeper === null && host.trim() === "") { setWrong("Type the name of your mail server."); return; }
    if (secret.trim() === "") { setWrong("Paste the app password."); return; }
    const mine = turn.current;
    const ok = await run("add", async () => {
      const v = await api.mailboxAdd({ address: known.of, password: secret, ...(keeper === null ? { host: host.trim(), port: port.trim(), user: user.trim() } : { keeper: keeper.name }) });
      setPassword("");
      onView(v);
      if (turn.current === mine) setMade(v);
    });
    // Who keeps it may be another by now, and then the steps say so.
    if (!ok && keeper !== null) await api.mailboxFind(known.of).then((f) => { if (turn.current === mine) setKnown({ ...f, of: known.of }); }).catch(() => { /* what is shown stays */ });
  };
  const paste = (next: string): void => {
    // A whole one that came in one go was pasted, and there is nothing left to press. One that is typed is left alone until it is sent.
    const pasted = next.length - password.length > 1;
    setPassword(next);
    setWrong(null);
    if (pasted && M.isWhole(keeper?.looks ?? null, next)) void connect(next);
  };
  const change = (set: (v: string) => void) => (e: { target: { value: string } }): void => { set(e.target.value); setWrong(null); };
  const back = (): void => { setKnown(null); setPassword(""); setWrong(null); };

  const secret = (
    <form onSubmit={(e) => { e.preventDefault(); void connect(password); }} className="flex w-full flex-col items-start gap-3">
      {known !== null && keeper === null && (
        <div className="flex w-full flex-col gap-4">
          <Field label="Mail server" value={host} inputMode="url" {...PLAIN} placeholder="imap.example.com" maxLength={253} onChange={change(setHost)} hint={M.SERVER_HINT} />
          {!other ? <div className="-ml-5 -mt-2 lg:-ml-4"><Button look="quiet" onClick={() => setOther(true)}>Another port or name</Button></div> : (
            <>
              <Field label="Port" value={port} inputMode="numeric" autoComplete="off" maxLength={5} onChange={change(setPort)} hint="993 almost everywhere." />
              <Field label="Name to sign in with" value={user} {...PLAIN} maxLength={254} onChange={change(setUser)} hint="Leave it empty if it is your mail address." />
            </>
          )}
        </div>
      )}
      <div className="w-full"><Field label="App password" {...SECRET} value={password} onChange={(e) => paste(e.target.value)} hint={M.PASSWORD_HINT} /></div>
      {wrong !== null && <Wrong words={wrong} />}
      <Button type="submit" waiting={doing === "add"}>Connect it</Button>
      {doing === "add" && <p role="status" className="text-sm text-text-secondary">Signing in. This can take a minute.</p>}
    </form>
  );

  let body: ReactNode;
  if (made !== null && known !== null) body = <Connected address={known.of} view={made} onAddress={onAddress} onClose={onClose} />;
  else if (known === null) body = (
    <form onSubmit={(e) => void find(e)} className="flex flex-col gap-6">
      <Field label="Your mail address" value={address} type="email" inputMode="email" {...PLAIN} maxLength={254} onChange={change(setAddress)} />
      <div className="flex flex-col items-start gap-3">{wrong !== null && <Wrong words={wrong} />}<Button type="submit" waiting={doing === "find"}>Go on</Button></div>
      <p className={QUIET}>{M.ACCOUNT_LINE}</p>
      <div className="-ml-5 lg:-ml-4"><Button look="quiet" onClick={onAddress}>{BY_ADDRESS}</Button></div>
    </form>
  );
  else body = (
    <div className="flex flex-col gap-6">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <div className="min-w-0"><p className="truncate text-md font-medium text-text">{known.of}</p>{keeper !== null && <p className="text-sm text-text-secondary">{keeper.name} keeps it.</p>}</div>
        <Button look="quiet" disabled={doing !== null} onClick={back}>Change</Button>
      </div>
      {known.refused !== null ? (
        <>
          <p className="break-words text-md text-text">{known.refused}</p>
          <Part title="Its calendar">
            <p className={QUIET}>AGNTI can still show your day. Publish the calendar where you keep it, and give AGNTI the address you get.</p>
            <div className="mt-1"><Button onClick={onAddress}>{BY_ADDRESS}</Button></div>
          </Part>
        </>
      ) : keeper === null ? (
        <><p className={QUIET}>AGNTI doesn't know who keeps this one. Your provider's help names its mail server, and says how to make an app password.</p>{secret}</>
      ) : (
        <ol className="flex flex-col gap-6">
          <Step n={1} title={`Make a password for AGNTI at ${keeper.name.replace(/ Mail$/, "")}.`}>
            <p className={QUIET}>{keeper.steps || keeper.line}</p>
            {keeper.page !== null && <PageButton href={keeper.page}>Open {siteWords(keeper.page)}</PageButton>}
            {keeper.first !== null && <div className="flex flex-col"><p className={QUIET}>{keeper.first.line}</p><TextLink href={keeper.first.page} out>Turn it on</TextLink></div>}
          </Step>
          <Step n={2} title={keeper.looks === null ? "Paste it here." : "Paste it here, and AGNTI signs in."}>{secret}</Step>
        </ol>
      )}
    </div>
  );
  return <Sheet open={open} title={M.MAIL_ADD} onClose={onClose}>{body}</Sheet>;
}
