// This device and the others: a short code for one more, Face ID and the devices that have it, and signing out here or everywhere else.
import { useEffect, useState } from "react";
import { ChevronRight, LogOut } from "lucide-react";
import type { AccountSheetDevice } from "./account-sheet.tsx";
import { api } from "./api.ts";
import type { PasskeyEntry } from "./api.ts";
import { clock, shortDay } from "./dates.ts";
import { DEVICE_ANOTHER, DEVICE_LIST, DEVICE_OTHERS, othersWords, passkeyLine, removeWords } from "./device-sheet-words.ts";
import { deviceWords, passkeyTitle } from "./device-words.ts";
import { FRAME_SIGN_OUT_LABEL } from "./frame-model.ts";
import { Dialog, Sheet } from "./overlays.tsx";
import { Button, ListGroup, ListRow, SectionHeader } from "./ui.tsx";

const CHEVRON = <ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />;

export function DeviceSheet({ device, onClose }: { device?: AccountSheetDevice; onClose: () => void }) {
  const [code, setCode] = useState<{ code: string; until: string } | null>(null);
  const [passkeys, setPasskeys] = useState<PasskeyEntry[]>([]);
  const [removing, setRemoving] = useState<PasskeyEntry | null>(null);
  const [doing, setDoing] = useState(false);
  const [said, setSaid] = useState<{ words: string; wrong: boolean } | null>(null);
  const read = async (): Promise<void> => { setPasskeys((await api.passkeys()).passkeys); };
  useEffect(() => { void read().catch(() => {}); }, []);
  // A code that no longer works is not left on the screen.
  useEffect(() => {
    if (code === null) return;
    const over = setTimeout(() => setCode(null), Math.max(0, Date.parse(code.until) - Date.now()));
    return () => clearTimeout(over);
  }, [code]);
  const run = async (go: () => Promise<string | null>): Promise<void> => {
    if (doing) return;
    setDoing(true);
    setSaid(null);
    try {
      const words = await go();
      if (words !== null) setSaid({ words, wrong: false });
    } catch (e) { setSaid({ words: e instanceof Error ? e.message : "That did not work. Try again.", wrong: true }); } finally { setDoing(false); }
  };
  const another = () => run(async () => { setCode(await api.deviceCode()); return null; });
  const others = () => run(async () => { const { ended, apps } = await api.signOutOthers(); setCode(null); return othersWords(ended, apps === true); });
  const remove = (p: PasskeyEntry) => run(async () => { setRemoving(null); await api.removePasskey(p.id); await read(); return `"${p.name}" is removed.`; });
  return (
    <Sheet open title="This device and sign out" onClose={onClose}>
      <div className="flex flex-col gap-6">
        {code !== null && (
          <section aria-label="Code for another device" className="flex flex-col gap-2 rounded-card bg-field p-4">
            <p className="text-md">Type this on the other device:</p>
            <p className="font-mono text-2xl font-medium" aria-label={code.code.split("").join(" ")}>{code.code}</p>
            <p className="text-sm">It works once, until {clock(new Date(code.until))}.</p>
          </section>
        )}
        <ListGroup label="This device">
          <ListRow title={DEVICE_ANOTHER} line={code === null ? "Shows a short code to type there." : "Make a new code. The one above stops working."}
            onClick={() => { void another(); }} trailing={CHEVRON} />
          <ListRow title={passkeyTitle(deviceWords(device?.userAgent ?? ""))} line="Signs you in, and is asked for when you approve a spend."
            onClick={() => device?.onPasskeySetup()} trailing={CHEVRON} />
          <ListRow title={DEVICE_OTHERS} line="Use this when a device is lost. This one stays signed in. Other AI apps can't read your notes either until you turn that on again."
            onClick={() => { void others(); }} trailing={CHEVRON} />
        </ListGroup>
        {passkeys.length > 0 && (
          <section className="flex flex-col">
            <SectionHeader title={DEVICE_LIST} />
            <ListGroup label={DEVICE_LIST}>
              {passkeys.map((p) => (
                <ListRow key={p.id} title={<span className="line-clamp-2 whitespace-normal break-words">{p.name}</span>} line={passkeyLine(p, shortDay)}
                  trailing={<Button look="quiet" label={`Remove ${p.name}`} onClick={() => setRemoving(p)}>Remove</Button>} />
              ))}
            </ListGroup>
            <p className="mt-2 text-sm text-text-secondary">Lost one? Remove it here too. Signing out does not take this away.</p>
          </section>
        )}
        <p role={said?.wrong ? "alert" : "status"} className={said === null ? "sr-only" : said.wrong ? "text-md text-danger" : "text-md text-text"}>{said?.words ?? ""}</p>
        <Button look="secondary" icon={LogOut} onClick={() => device?.onSignOut()}
          disabled={device?.signOutDisabled} why={device?.signOutWhy ?? undefined} wide>{FRAME_SIGN_OUT_LABEL}</Button>
      </div>
      <Dialog open={removing !== null} title="Remove this device?" body={removing === null ? "" : removeWords(removing.name)} action="Remove" danger
        onAction={() => { if (removing !== null) void remove(removing); }} onCancel={() => setRemoving(null)} />
      <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />
    </Sheet>
  );
}
