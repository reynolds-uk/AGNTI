// What is being done for the owner, on Today: what works now, what rests, and what is stuck. The rest is on Work.
import { useState } from "react";
import { openAddress } from "./address.ts";
import { Toast } from "./overlays.tsx";
import type { ToastMessage } from "./overlays.tsx";
import { Button, ListGroup, SectionHeader } from "./ui.tsx";
import { todayWork } from "./work-list-model.ts";
import { useWork } from "./work-live.ts";
import { WorkRow, useWorkDoing } from "./work-rows.tsx";

export function WorkOnToday({ now }: { now: Date }) {
  const { view } = useWork();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const doing = useWorkDoing((text) => setToast({ id: Date.now(), text, error: true }));
  const { rows, more } = todayWork(view);
  if (rows.length === 0 && more === "") return null;
  return (
    <section aria-label="Work" className="min-w-0">
      <SectionHeader title="Work" />
      <ListGroup label="Work">
        {rows.map((i) => <li key={i.key} className="list-row"><WorkRow small item={i} now={now} onOpen={(x) => { if (x.opens !== null) openAddress(x.opens); }} onDo={doing.press} /></li>)}
      </ListGroup>
      <div className="-ml-5 mt-1 flex lg:-ml-4"><Button look="quiet" onClick={() => openAddress("/work")}>{more === "" ? "See all work" : more}</Button></div>
      {doing.drawn}
      <Toast toast={toast} onGone={() => setToast(null)} />
    </section>
  );
}
