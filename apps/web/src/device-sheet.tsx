// This device and the others: a short code for one more, Face ID, and signing out here or everywhere else.
import { useState } from "react";
import { ChevronRight, LogOut } from "lucide-react";
import type { AccountSheetDevice } from "./account-sheet.tsx";
import { api } from "./api.ts";
import { clock } from "./dates.ts";
import { DEVICE_ANOTHER, DEVICE_OTHERS, othersWords } from "./device-sheet-words.ts";
import { deviceWords, passkeyTitle } from "./device-words.ts";
import { FRAME_SIGN_OUT_LABEL } from "./frame-model.ts";
import { Sheet } from "./overlays.tsx";
import { Button, ListGroup, ListRow } from "./ui.tsx";

const CHEVRON = <ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />;

export function DeviceSheet({ device, onClose, shown = null }: {
  device?: AccountSheetDevice; onClose: () => void;
  /** A code already made, for the gallery. */
  shown?: { code: string; until: string } | null;
}) {
  const [code, setCode] = useState(shown);
  const [doing, setDoing] = useState<"code" | "others" | null>(null);
  const [said, setSaid] = useState<{ words: string; wrong: boolean } | null>(null);
  const run = async (what: "code" | "others", go: () => Promise<void>): Promise<void> => {
    if (doing !== null) return;
    setDoing(what);
    setSaid(null);
    try { await go(); } catch (e) { setSaid({ words: e instanceof Error ? e.message : "That did not work. Try again.", wrong: true }); } finally { setDoing(null); }
  };
  const another = () => run("code", async () => { setCode(await api.deviceCode()); });
  const others = () => run("others", async () => { setSaid({ words: othersWords((await api.signOutOthers()).ended), wrong: false }); });
  const until = code === null ? null : new Date(code.until);
  return (
    <Sheet open title="This device and sign out" onClose={onClose}>
      <div className="flex flex-col gap-6">
        {code !== null && until !== null && (
          <section aria-label="Code for another device" className="on-mark flex flex-col gap-2 rounded-card bg-mark p-4 text-mark-text">
            <p className="text-md">Type this on the other device:</p>
            <p className="font-mono text-2xl font-bold" aria-label={code.code.split("").join(" ")}>{code.code}</p>
            <p className="text-sm">It works once, until {clock(until)}.</p>
          </section>
        )}
        <ListGroup label="This device">
          <ListRow title={DEVICE_ANOTHER} line={code === null ? "Shows a short code to type there." : "Make a new code. The one above stops working."}
            onClick={() => { void another(); }} trailing={CHEVRON} />
          <ListRow title={passkeyTitle(deviceWords(device?.userAgent ?? ""))} line="Signs you in, and is asked for when you approve a spend."
            onClick={() => device?.onPasskeySetup()} trailing={CHEVRON} />
          <ListRow title={DEVICE_OTHERS} line="Use this when a device is lost. This one stays signed in."
            onClick={() => { void others(); }} trailing={CHEVRON} />
        </ListGroup>
        <p role={said?.wrong ? "alert" : "status"} className={said === null ? "sr-only" : said.wrong ? "text-md text-danger" : "text-md text-text"}>{said?.words ?? ""}</p>
        <Button look="secondary" icon={LogOut} onClick={() => device?.onSignOut()}
          disabled={device?.signOutDisabled} why={device?.signOutWhy ?? undefined} wide>{FRAME_SIGN_OUT_LABEL}</Button>
      </div>
      <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />
    </Sheet>
  );
}
