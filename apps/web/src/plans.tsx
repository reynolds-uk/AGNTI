// Your AIs: what happens when a plan runs low. Routes, a program of its own, can say beforehand; another AI may take over.
import { useEffect, useState } from "react";
import { ChevronRight, Gauge, Repeat2 } from "lucide-react";
import { askRoutesAgain, getPlans, installRoutes, setPlans } from "./ais-api.ts";
import { ChoiceRow, Choices, Part, TextLink, useWork, Wrong } from "./ais-parts.tsx";
import { Sheet } from "./overlays.tsx";
import { Button, ListGroup, ListRow, SectionHeader } from "./ui.tsx";
import * as M from "./plans-model.ts";
import type { Plans } from "./plans-model.ts";

const CHEVRON = <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />;
export type PlansOpen = "routes" | "take-over" | null;

/** Read once when the page opens, and every few seconds while Routes is being put in or is looking. */
export function usePlans(/** Read again when this changes. */ stamp = "") {
  const [plans, setNow] = useState<Plans | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const installing = plans?.routes.installing === true || plans?.routes.asking === true;
  useEffect(() => {
    let live = true;
    const read = (): void => { void getPlans().then((p) => { if (live) { setNow(p); setLost(null); } }).catch((e: unknown) => { if (live) setLost(e instanceof Error ? e.message : "This could not be read."); }); };
    if (!installing) { read(); return () => { live = false; }; }
    const every = setInterval(read, 3_000);
    return () => { live = false; clearInterval(every); };
  }, [installing, stamp]);
  return { plans, lost, setPlans: setNow };
}

export function PlansSection({ plans, lost, onChanged, first = null }: { plans: Plans | null; lost: string | null; onChanged: (p: Plans) => void; first?: PlansOpen }) {
  const [open, setOpen] = useState<PlansOpen>(first);
  const { doing, wrong, run } = useWork();
  if (plans === null) return lost === null ? null : <section className="flex min-w-0 flex-col"><SectionHeader title={M.PLANS_TITLE} /><Wrong words={lost} /></section>;
  const { routes } = plans, close = (): void => setOpen(null);
  const change = (name: string, o: Parameters<typeof setPlans>[0]): void => { void run(name, async () => onChanged(await setPlans(o))); };
  /** Where it is not there yet, it is turned on first, so that it is asked as soon as it has come. */
  const use = (): void => { void run("use", async () => { let now = await setPlans({ routes: true }); if (!now.routes.installed) now = await installRoutes(); onChanged(now); }); };
  const icon = (Icon: typeof Gauge) => <span className="flex size-8 items-center justify-center"><Icon aria-hidden className="size-5 text-text-secondary" strokeWidth={1.75} /></span>;
  const missing = routes.reached && !routes.installed;
  return (
    <section className="flex min-w-0 flex-col">
      <SectionHeader title={M.PLANS_TITLE} />
      <ListGroup label={M.PLANS_TITLE}>
        <ListRow title={M.LEFT_TITLE} line={M.routesLine(plans)} leading={icon(Gauge)} trailing={CHEVRON} onClick={() => setOpen("routes")} />
        <ListRow title={M.TAKE_OVER_TITLE} line={plans.takeOver ? M.TAKE_OVER_YES : M.TAKE_OVER_NO} leading={icon(Repeat2)} trailing={CHEVRON} onClick={() => setOpen("take-over")} />
      </ListGroup>
      <Sheet open={open === "routes"} title={M.LEFT_TITLE} onClose={close}>
        <div className="flex flex-col gap-6">
          <p className="text-md text-text-secondary">{M.ROUTES_WHAT}{M.tellsWords(plans.tells)}</p>
          <ul className="flex list-disc flex-col gap-2 pl-5 text-md text-text">{M.ROUTES_GIVES.map((g) => <li key={g}>{g}</li>)}</ul>
          {!routes.on && <p className="text-md text-text-secondary">{M.ROUTES_WITHOUT}</p>}
          {!routes.reached && <Wrong words={M.ROUTES_AWAY} />}
          {missing && routes.waits && routes.on && <p className="text-md text-text-secondary">{M.routesComes(plans.tells)}</p>}
          {missing && !routes.waits && !routes.installing && <p className="text-md text-text-secondary">{M.ROUTES_INSTALL}</p>}
          {routes.wrong !== null && !routes.installing && <Wrong words={`Routes could not be put in: ${routes.wrong}.`} />}
          {(!routes.on || (missing && !routes.waits) || routes.installing) && <Button look="primary" waiting={doing === "use" || routes.installing} disabled={!routes.reached} onClick={use}>{routes.installing ? "Putting Routes in" : missing ? "Get Routes and use it" : "Use Routes"}</Button>}
          {routes.on && routes.installed && !routes.installing && (
            <div className="flex flex-col items-start gap-2">
              {routes.silent !== null && !routes.asking && <Wrong words={M.silentWords(routes.silent)} />}
              <Button look="secondary" waiting={doing === "again" || routes.asking} onClick={() => void run("again", async () => onChanged(await askRoutesAgain()))}>{routes.asking ? "Looking" : "Look again now"}</Button>
            </div>
          )}
          {routes.on && (
            <Part title={M.KEEP_TITLE}>
              <p className="text-md text-text-secondary">{M.KEEP_WHAT}</p>
              <Choices label={M.KEEP_TITLE}>
                {plans.keeps.map((n) => <ChoiceRow key={n} on={n === plans.keep} waiting={doing === `keep ${n}`} title={M.keepWords(n)} onPick={() => change(`keep ${n}`, { keep: n })} />)}
              </Choices>
            </Part>
          )}
          {wrong !== null && <Wrong words={wrong} />}
          {routes.on && !routes.installing && <Button look="quiet" waiting={doing === "off"} onClick={() => change("off", { routes: false })}>{missing ? M.ROUTES_LEAVE : "Stop using Routes"}</Button>}
          <TextLink href={M.ROUTES_PAGE} out>routes.sh</TextLink>
        </div>
      </Sheet>
      <Sheet open={open === "take-over"} title={M.TAKE_OVER_TITLE} onClose={close}>
        <div className="flex flex-col gap-4">
          {M.TAKE_OVER_WHAT.map((p) => <p key={p} className="text-md text-text-secondary">{p}</p>)}
          <Choices label={M.TAKE_OVER_TITLE}>
            <ChoiceRow on={!plans.takeOver} waiting={doing === "wait"} title={M.TAKE_OVER_NO} onPick={() => change("wait", { takeOver: false })} />
            <ChoiceRow on={plans.takeOver} waiting={doing === "over"} title={M.TAKE_OVER_YES} onPick={() => change("over", { takeOver: true })} />
          </Choices>
          {wrong !== null && <Wrong words={wrong} />}
        </div>
      </Sheet>
    </section>
  );
}

/** For the first set-up: what else comes with a plan, and a way to leave it out, before anything is fetched. */
export function RoutesComes({ stamp }: { /** Which AIs are connected: one more may have brought it. */ stamp: string }) {
  const { plans, setPlans: setNow } = usePlans(stamp);
  const { doing, wrong, run } = useWork();
  if (plans === null || !plans.routes.reached) return null;
  const { on, waits, installed, installing } = plans.routes;
  const change = (routes: boolean): void => { void run("routes", async () => setNow(await setPlans({ routes }))); };
  return (
    <div className="flex flex-col items-start gap-1">
      <p role="status" className="max-w-reading text-sm text-text-secondary">{!on ? M.ROUTES_LEFT_OUT : installing ? "Routes is being put in." : installed ? "Routes is here, and sees how much of your plans is left." : waits ? M.routesComes(plans.tells) : M.ROUTES_WITHOUT}</p>
      {wrong !== null && <Wrong words={wrong} />}
      {(!on || waits) && !installing && <div className="-ml-4"><Button look="quiet" waiting={doing !== null} onClick={() => change(!on)}>{on ? M.ROUTES_LEAVE : M.ROUTES_TAKE}</Button></div>}
    </div>
  );
}
