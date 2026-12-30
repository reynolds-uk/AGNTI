// Offers notices to somebody who has just set a job that writes while they are away: once on a device, and only where one press does it.
import { useEffect, useState } from "react";
import { readDeviceItem, writeDeviceItem } from "./device-store.ts";
import { NOTICES_ARE_ON, NOTICES_OFFER, NOTICES_OFFERED_KEY, NOTICES_ON, NOTICES_SAY } from "./phone-notices-model.ts";
import { useNotices } from "./use-notices.ts";
import { Button } from "./ui.tsx";

export function NoticesOffer() {
  const [fresh, setFresh] = useState(() => readDeviceItem(NOTICES_OFFERED_KEY) === null);
  const { view, state, busy, failed, turn } = useNotices(fresh);
  const [offered, setOffered] = useState(false);
  const fits = fresh && state?.kind === "off" && view?.address === false;
  useEffect(() => { if (fits) { setOffered(true); writeDeviceItem(NOTICES_OFFERED_KEY, "1"); } }, [fits]);
  if (!fresh || !offered || state === null) return null;
  if (state.kind === "on") return <p role="status" className="text-md text-text-secondary">{NOTICES_ARE_ON}</p>;
  return (
    <section aria-label="Notices" className="flex flex-col items-start gap-3 rounded-card bg-surface-selected p-4">
      <p className="break-words text-md text-text">{state.kind === "off" ? <>{NOTICES_OFFER} <span className="text-text-secondary">{NOTICES_SAY}</span></> : state.line}</p>
      {failed !== null && <p role="alert" className="break-words text-sm text-danger">{failed}</p>}
      {state.kind === "off" && (
        <div className="flex flex-wrap gap-2">
          <Button look="secondary" waiting={busy} onClick={() => turn(true)}>{NOTICES_ON}</Button>
          <Button look="quiet" onClick={() => setFresh(false)}>Not now</Button>
        </div>
      )}
    </section>
  );
}
