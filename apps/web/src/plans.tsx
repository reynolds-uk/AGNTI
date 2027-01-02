// Your AIs: what happens when a plan runs low. Routes, a program of its own, can say beforehand; another AI may take over.
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { askRoutesAgain, getPlans, installRoutes, setPlans } from "./ais-api.ts";
import { Part, TextLink, useWork, Wrong } from "./ais-parts.tsx";
import { useKeptPage } from "./kept-page.ts";
import { Sheet } from "./overlays.tsx";
import { Button, SectionHeader, Segmented, SkeletonRows, useShowSkeleton } from "./ui.tsx";
import * as M from "./plans-model.ts";
import type { PlanLeft, Plans } from "./plans-model.ts";

export type PlansOpen = "routes" | null;

/** Read once when the page opens, and every few seconds while Routes is being put in or is looking. */
export function usePlans(/** Read again when this changes. */ stamp = "") {
  const [plans, setNow] = useKeptPage<Plans>("plans");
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

/** How much is left of one plan, as a bar with its words. */
function LeftBar({ name, left }: { name: string; left: PlanLeft }) {
  const share = M.leftShare(left), low = share <= 20;
  return (
    <li className="flex min-w-0 flex-col gap-1.5">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm"><span className="font-medium text-text">{name}</span><span className="text-text-secondary">{M.leftWords(left)}</span></p>
      <svg aria-hidden viewBox="0 0 100 1" preserveAspectRatio="none" className="h-1.5 w-full rounded-pill bg-surface-selected"><rect height={1} width={share === 0 ? 0 : Math.max(2, share)} className={low ? "fill-attention" : "fill-text"} /></svg>
    </li>
  );
}

/** Routes stands first on Your AIs: what is left of every plan, and the two rules by which AGNTI uses them. */
export function PlansSection({ plans, lost, names, onChanged, first = null }: { plans: Plans | null; lost: string | null; /** The connected AIs, by their id. */ names: ReadonlyMap<string, string>; onChanged: (p: Plans) => void; first?: PlansOpen }) {
  const [open, setOpen] = useState<PlansOpen>(first);
  const { doing, wrong, run } = useWork();
  const slow = useShowSkeleton(plans === null && lost === null);
  if (plans === null) return lost !== null ? <section className="flex min-w-0 flex-col"><SectionHeader title={M.PLANS_TITLE} /><Wrong words={lost} /></section> : <div className="min-h-40">{slow && <SkeletonRows rows={2} label="Asking Routes" />}</div>;
  const { routes } = plans, close = (): void => setOpen(null);
  const change = (name: string, o: Parameters<typeof setPlans>[0]): void => { void run(name, async () => onChanged(await setPlans(o))); };
  /** Where it is not there yet, it is turned on first, so that it is asked as soon as it has come. */
  const use = (): void => { void run("use", async () => { let now = await setPlans({ routes: true }); if (!now.routes.installed) now = await installRoutes(); onChanged(now); }); };
  const missing = routes.reached && !routes.installed, works = routes.on && routes.installed && !routes.installing;
  const bars = Object.entries(plans.left).flatMap(([id, left]) => { const name = names.get(id); return name === undefined ? [] : [{ id, name, left }]; });
  return (
    <section aria-label={M.PLANS_TITLE} className="flex min-w-0 flex-col gap-5 rounded-card border border-border bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 max-w-reading">
          <h2 className="text-lg text-text">{M.PLANS_TITLE}</h2>
          <p className="mt-0.5 text-md text-text-secondary lg:text-sm">{M.ROUTES_LINE}</p>
        </div>
        <div className="-mx-4 flex flex-wrap items-center">
          {works && <Button look="quiet" icon={RefreshCw} waiting={doing === "again" || routes.asking} onClick={() => void run("again", async () => onChanged(await askRoutesAgain()))}>{M.routesLine(plans)}</Button>}
          <Button look="quiet" onClick={() => setOpen("routes")}>{M.LEFT_TITLE}</Button>
        </div>
      </div>
      {!works ? (
        <div className="flex flex-col items-start gap-3">
          <p className="max-w-reading text-md text-text-secondary">{!routes.reached ? M.ROUTES_AWAY : routes.installing ? "Routes is being put in." : routes.on && routes.waits ? M.routesComes(plans.tells) : M.ROUTES_WITHOUT}</p>
          {routes.wrong !== null && !routes.installing && <Wrong words={`Routes could not be put in: ${routes.wrong}.`} />}
          {routes.reached && <Button look="primary" waiting={doing === "use" || routes.installing} onClick={use}>{routes.installing ? "Putting Routes in" : missing ? "Get Routes now" : "Use Routes"}</Button>}
        </div>
      ) : (
        <div className="columns-that-fit items-start gap-x-16 gap-y-6">
          {bars.length > 0 ? <ul aria-label="What is left" className="flex min-w-0 flex-col gap-4">{bars.map((b) => <LeftBar key={b.id} name={b.name} left={b.left} />)}</ul>
            : <p className="text-md text-text-secondary">{routes.silent !== null ? M.silentWords(routes.silent) : "What is left shows here once a plan that Routes can ask is signed in."}</p>}
          <div className="flex min-w-0 flex-col gap-4">
            <Rule title={M.KEEP_SHORT}><Segmented small label={M.KEEP_TITLE} value={String(plans.keep)} options={plans.keeps.map((n) => ({ value: String(n), label: `${n}%` }))} onChange={(n) => change("keep", { keep: Number(n) })} /></Rule>
            <Rule title={M.OVER_SHORT}><Segmented small label={M.TAKE_OVER_TITLE} value={plans.takeOver ? "over" : "wait"} options={[{ value: "over", label: M.OVER_OPTIONS.over }, { value: "wait", label: M.OVER_OPTIONS.wait }]} onChange={(v) => change("over", { takeOver: v === "over" })} /></Rule>
          </div>
        </div>
      )}
      {wrong !== null && <Wrong words={wrong} />}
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
          {works && routes.silent !== null && !routes.asking && <Wrong words={M.silentWords(routes.silent)} />}
          <Part title={M.KEEP_TITLE}><p className="text-md text-text-secondary">{M.KEEP_WHAT}</p></Part>
          <Part title={M.TAKE_OVER_TITLE}>{M.TAKE_OVER_WHAT.map((p) => <p key={p} className="text-md text-text-secondary">{p}</p>)}</Part>
          {wrong !== null && <Wrong words={wrong} />}
          {routes.on && !routes.installing && <Button look="quiet" waiting={doing === "off"} onClick={() => change("off", { routes: false })}>{missing ? M.ROUTES_LEAVE : "Stop using Routes"}</Button>}
          <TextLink href={M.ROUTES_PAGE} out>routes.sh</TextLink>
        </div>
      </Sheet>
    </section>
  );
}

/** One of the owner's rules: its name, and the choice beside it. */
function Rule({ title, children }: { title: string; children: ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-1.5"><p className="text-sm font-medium text-text">{title}</p>{children}</div>;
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
