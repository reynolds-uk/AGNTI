// Whether a workshop is set up, read from the same status the System screen shows.
import { useEffect, useState } from "react";
import { getSystem } from "./system-api.ts";

/** The last answer read, so a sheet opened again does not change its words a moment later. */
let lastKnown: boolean | null = null;

/** The last answer read, at the moment it is asked for. The New job sheet reads one each time it opens. */
export function workshopSetUpNow(): boolean | null {
  return lastKnown;
}

/** true or false once System's status has said; null while it is not known, so the usual words stay. */
export function useWorkshopSetUp(active: boolean): boolean | null {
  const [setUp, setSetUp] = useState<boolean | null>(lastKnown);
  useEffect(() => {
    if (!active) return;
    let live = true;
    setSetUp(lastKnown);
    void getSystem().then((reply) => {
      lastKnown = reply.status.workshop.configured;
      if (live) setSetUp(lastKnown);
    }).catch(() => {
      // A status that cannot be read says nothing about the workshop, so what was known stays.
    });
    return () => { live = false; };
  }, [active]);
  return setUp;
}
