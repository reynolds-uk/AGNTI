// One mailbox on its own: how it was read, its calendars, who may see it, and taking it away.
import { useEffect, useState } from "react";
import { ChoiceRow, Choices, Part, Wrong, useWork } from "./ais-parts.tsx";
import { api } from "./api.ts";
import { SEE_ALLOWED, SEE_HERE, readWords } from "./calendar-model.ts";
import * as M from "./mail-model.ts";
import type { MailboxRow, MailboxesView } from "./mail-model.ts";
import { Dialog, Sheet } from "./overlays.tsx";
import { Button, Field, cx } from "./ui.tsx";

const SECRET = { type: "password", autoComplete: "off", autoCapitalize: "none", autoCorrect: "off", spellCheck: false, maxLength: 500 } as const;

export function MailboxSheet({ one, allowed, notTold, online, onClose, onView }: { one: MailboxRow | null; allowed: readonly string[]; notTold: readonly string[]; online: boolean; onClose: () => void; onView: (v: MailboxesView) => void }) {
  const { doing, wrong, run, setWrong } = useWork();
  const [asking, setAsking] = useState<"share" | "away" | null>(null);
  const [password, setPassword] = useState("");
  const [brought, setBrought] = useState<string | null>(null);
  useEffect(() => { setAsking(null); setBrought(null); setPassword(""); setWrong(null); }, [one?.id]);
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
          {one.calendars !== null && !one.wantsPassword && (
            <Part title="Its calendars">
              {one.calendars > 0 ? <p className="text-md text-text-secondary lg:text-sm">{one.calendars === 1 ? "One is" : `${one.calendars} are`} read too. Each has its own line under this account.</p> : (
                <>
                  <p className="text-md text-text-secondary lg:text-sm">{brought ?? "None of them is here. AGNTI can read them with the same password."}</p>
                  <div className="mt-1"><Button look="secondary" waiting={doing === "calendars"} disabled={!online} why={why} onClick={() => void run("calendars", async () => { const v = await api.mailboxCalendars(one.id); setBrought(M.broughtWords(v.brought)); onView(v); })}>Bring them in</Button></div>
                </>
              )}
            </Part>
          )}
          <Part title="Who may see it">
            <Choices label="Who may see it">
              <ChoiceRow on={!one.shared} waiting={doing === "private"} title={SEE_HERE} onPick={() => { if (one.shared) void act("private", () => api.mailboxChange(one.id, { shared: false })); }} />
              <ChoiceRow on={one.shared} waiting={doing === "share"} title={SEE_ALLOWED} onPick={() => { if (!one.shared) setAsking("share"); }} />
            </Choices>
            <p className="text-md text-text-secondary lg:text-sm">{M.mailSeenWords(one.shared, allowed, notTold)}{one.calendars !== null && one.calendars > 0 && " What you choose here goes for its calendars too."}</p>
          </Part>
          <div className="-ml-5 lg:-ml-4"><Button look="danger-quiet" waiting={doing === "away"} disabled={!online} why={why} onClick={() => setAsking("away")}>Take it away</Button></div>
        </div>
      </Sheet>
      {/* Beside the sheet and not inside it: Esc on a question closes the question alone. */}
      <Dialog open={asking === "share"} title={`Let the AIs you allowed see ${one.address}?`} body={M.mailShareBody(allowed, one.calendars ?? 0)} action="Let them see it" cancel="Keep it private"
        onCancel={() => setAsking(null)} onAction={() => { setAsking(null); void act("share", () => api.mailboxChange(one.id, { shared: true })); }} />
      <Dialog open={asking === "away"} danger title={`Take ${one.address} away?`} action="Take it away" cancel="Keep it"
        body="Its app password, its calendars and all that was read from it are taken off AGNTI's computer. Your mail and your calendars themselves stay as they are. What an AI said about it stays in Chat."
        onCancel={() => setAsking(null)} onAction={() => { setAsking(null); void act("away", () => api.mailboxAway(one.id)).then((ok) => { if (ok) onClose(); }); }} />
    </>
  );
}
