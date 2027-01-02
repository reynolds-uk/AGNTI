// One calendar on its own, and adding one by its private address: how it was read, who may see it, its name, and taking it away.
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ChevronRight } from "lucide-react";
import { api } from "./api.ts";
import { ChoiceRow, Choices, Part, Wrong, useWork } from "./ais-parts.tsx";
import * as M from "./calendar-model.ts";
import type { CalendarRow, CalendarsView } from "./calendar-model.ts";
import { Dialog, Sheet } from "./overlays.tsx";
import { Button, Field, ListGroup, ListRow, cx } from "./ui.tsx";

const CHEVRON = <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />;

/** Where the three most used calendars show the address. */
function Where({ where }: { where: CalendarsView["where"] }) {
  return (
    <dl className="flex flex-col gap-4">
      {where.map((w) => <div key={w.name}><dt className="text-md font-medium text-text">{w.name}</dt><dd className="mt-0.5 break-words text-md text-text-secondary lg:text-sm">{w.line}</dd></div>)}
    </dl>
  );
}

export function AddByAddress({ open, where, onClose, onView, onMade }: { open: boolean; where: CalendarsView["where"]; onClose: () => void; onView: (v: CalendarsView) => void; onMade: (id: string) => void }) {
  const { doing, wrong, run, setWrong } = useWork();
  const [address, setAddress] = useState("");
  const [name, setName] = useState("");
  useEffect(() => { if (open) { setAddress(""); setName(""); setWrong(null); } }, [open]);
  const add = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (doing !== null) return;
    if (address.trim() === "") { setWrong("Paste the address of your calendar."); return; }
    await run("add", async () => { const v = await api.calendarAdd({ address: address.trim(), name: name.trim() }); setAddress(""); onView(v); if (v.made !== null) onMade(v.made); });
  };
  return (
    <Sheet open={open} title={M.BY_ADDRESS} onClose={onClose}>
      <form onSubmit={(e) => void add(e)} className="flex flex-col gap-6">
        <Field label="Its private address" value={address} inputMode="url" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="https://" maxLength={2000}
          onChange={(e) => { setAddress(e.target.value); setWrong(null); }} hint={M.ADDRESS_HINT} />
        <Field label="What to call it" value={name} autoComplete="off" maxLength={40} onChange={(e) => setName(e.target.value)} hint="Leave it empty to use the name it has." />
        <div className="flex flex-col gap-3">
          {wrong !== null && <Wrong words={wrong} />}
          <Button type="submit" wide waiting={doing === "add"}>Read it and add it</Button>
          {doing === "add" && <p role="status" className="text-sm text-text-secondary">Reading it. A large one can take a minute.</p>}
        </div>
        <Part title="Where to find the address"><Where where={where} /></Part>
      </form>
    </Sheet>
  );
}

export function CalendarSheet({ one, allowed, online, onClose, onView }: { one: CalendarRow | null; allowed: readonly string[]; online: boolean; onClose: () => void; onView: (v: CalendarsView) => void }) {
  const { doing, wrong, run, setWrong } = useWork();
  const [asking, setAsking] = useState<"share" | "away" | null>(null);
  const [name, setName] = useState<string | null>(null);
  useEffect(() => { setAsking(null); setName(null); setWrong(null); }, [one?.id]);
  if (one === null) return <Sheet open={false} title="" onClose={onClose}>{null}</Sheet>;
  const read = M.readWords(one, new Date()), unread = M.unreadWords(one);
  const act = (what: string, call: () => Promise<CalendarsView>): Promise<boolean> => run(what, async () => { onView(await call()); });
  const why = online ? undefined : "You are offline";
  const reading = one.reading || doing === "read";
  return (
    <>
      <Sheet open title={one.name} onClose={onClose}
        footer={<Button look="secondary" wide waiting={reading} disabled={!online} why={why} onClick={() => void act("read", () => api.calendarRead(one.id))}>Read it now</Button>}>
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <p role="status" className={cx("break-words text-md", read.bad ? "text-danger" : "text-text")}>{read.words}</p>
            {unread !== null && <p className="break-words text-md text-text-secondary">{unread}</p>}
            <p className="break-words text-sm text-text-tertiary">From {one.host}. AGNTI looks again every 15 minutes.</p>
            {wrong !== null && <Wrong words={wrong} />}
          </div>
          <Part title="Who may see it">
            <Choices label="Who may see it">
              <ChoiceRow on={!one.shared} waiting={doing === "private"} title={M.SEE_HERE} onPick={() => { if (one.shared) void act("private", () => api.calendarChange(one.id, { shared: false })); }} />
              <ChoiceRow on={one.shared} waiting={doing === "share"} title={M.SEE_ALLOWED} onPick={() => { if (!one.shared) setAsking("share"); }} />
            </Choices>
            <p className="text-md text-text-secondary lg:text-sm">{M.seenWords(one.shared, allowed)}</p>
          </Part>
          <Part title="Its name">
            {name === null ? <ListGroup label="Its name"><ListRow title={one.name} trailing={CHEVRON} onClick={() => setName(one.name)} /></ListGroup> : (
              <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void act("name", () => api.calendarChange(one.id, { name })).then((ok) => { if (ok) setName(null); }); }}>
                <Field label="New name" value={name} maxLength={40} autoComplete="off" onChange={(e) => setName(e.target.value)} />
                <div className="flex gap-2"><Button type="submit" waiting={doing === "name"} disabled={name.trim() === ""}>Save it</Button><Button look="quiet" onClick={() => setName(null)}>Cancel</Button></div>
              </form>
            )}
          </Part>
          <div className="-ml-5 lg:-ml-4"><Button look="danger-quiet" waiting={doing === "away"} disabled={!online} why={why} onClick={() => setAsking("away")}>Take it away</Button></div>
        </div>
      </Sheet>
      {/* Beside the sheet and not inside it: Esc on a question closes the question alone. */}
      <Dialog open={asking === "share"} title={`Let the AIs you allowed see ${one.name}?`} body={M.shareBody(allowed)} action="Let them see it" cancel="Keep it private"
        onCancel={() => setAsking(null)} onAction={() => { setAsking(null); void act("share", () => api.calendarChange(one.id, { shared: true })); }} />
      <Dialog open={asking === "away"} danger title={`Take ${one.name} away?`} action="Take it away" cancel="Keep it"
        body="Its address and what was read from it are taken off AGNTI's computer. The calendar itself stays as it is. What an AI said about it stays in Chat."
        onCancel={() => setAsking(null)} onAction={() => { setAsking(null); void act("away", () => api.calendarAway(one.id)).then((ok) => { if (ok) onClose(); }); }} />
    </>
  );
}
