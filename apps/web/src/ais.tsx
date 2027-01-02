// The AIs screen: who does what, the plans the owner already pays for, and any AI added with a key.
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, CloudOff, Columns3, Hammer, MessageSquare, Plus } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { getAis } from "./ais-api.ts";
import type { Ai, Ais } from "./ais-api.ts";
import {
  AIS_ADD, AIS_ADD_LINE, AIS_BUILDS, AIS_DAMAGED, AIS_DOCS_HREF, AIS_DOCS_LABEL, AIS_DOOR, AIS_ERROR_TITLE, AIS_LOADING, AIS_MINE, AIS_MORE, AIS_WHO,
  aiLine, aiUsable, chatLine, isMine,
} from "./ais-model.ts";
import { AiMark, AiStateWords, TextLink, Wrong } from "./ais-parts.tsx";
import { UseSection } from "./ai-use.tsx";
import { PlansSection, usePlans } from "./plans.tsx";
import type { PlansOpen } from "./plans.tsx";
import { LEFT_TITLE, leftWords, routesComes } from "./plans-model.ts";
import { useKeptPage } from "./kept-page.ts";
import { openAddress } from "./address.ts";
import { COMPARE_LINE, COMPARE_PATH, COMPARE_TITLE } from "./compare-model.ts";
import { AddSheet, AiSheet, ChooseSheet } from "./ais-sheets.tsx";
import { SYSTEM_OFFLINE_BODY, SYSTEM_OFFLINE_TITLE } from "./system-model.ts";
import { Empty, ErrorState, ListGroup, ListRow, SectionHeader, SkeletonRows, useOnline } from "./ui.tsx";
import { useShownLoading } from "./use-shown-loading.ts";

const FAILED = "Your AIs could not be read. Try again.";

/** Reads the AIs, keeps the last good reading while it reads again, and reads again when asked. `anew` forgets it each time. */
export function useAis(active = true, anew = false) {
  const [ais, setAis] = useKeptPage<Ais>("ais");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(active);
  const newest = useRef(0);
  const read = useCallback(async (quick: boolean) => {
    const mine = ++newest.current;
    setLoading(true);
    try {
      let next = await getAis(quick);
      if (mine === newest.current) { setAis(next); setError(null); }
      // The companies' tools take seconds to say how they stand. What they said before is on the page meanwhile.
      if (next.old === true) { next = await getAis(); if (mine === newest.current) setAis(next); }
    } catch (e) {
      if (mine === newest.current) setError(e instanceof Error ? e.message : FAILED);
    } finally { if (mine === newest.current) setLoading(false); }
  }, []);
  const reload = useCallback(() => read(false), [read]);
  useEffect(() => { if (active) { if (anew) { setAis(null); setError(null); } void read(true); } return () => { newest.current += 1; }; }, [active, anew, read]);
  // It may have been changed on another device meanwhile, and it says who may read the notes.
  useEffect(() => {
    if (!active) return;
    const back = (): void => { if (!document.hidden) void read(true); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [active, read]);
  return { ais, error, loading, reload };
}

const CHEVRON = <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />;
const icon = (Icon: LucideIcon) => <Icon aria-hidden className="size-5 shrink-0 text-text-secondary" strokeWidth={1.75} />;

export type AisOpen = { what: "choose" } | { what: "add"; company?: string } | { what: "ai"; id: string } | null;

export function AisView({ ais, onChanged, first = null, firstPlans = null, stale = null }: {
  ais: Ais; onChanged: () => void; first?: AisOpen; firstPlans?: PlansOpen;
  /** Why the newest reading failed, when an older one is shown. */
  stale?: string | null;
}) {
  const [open, setOpen] = useState<AisOpen>(first);
  const { plans, lost, setPlans } = usePlans();
  const left = (ai: Ai): string | null => { const l = plans?.left[ai.id]; return l === undefined || ai.state !== "ready" ? null : leftWords(l); };
  const open1 = (ai: Ai): void => setOpen({ what: "ai", id: ai.id });
  const row = (ai: Ai) => (
    <ListRow key={ai.id} title={ai.name} line={left(ai) ?? aiLine(ai)} leading={<AiMark ai={ai} />} selected={open?.what === "ai" && open.id === ai.id}
      trailing={<><AiStateWords ai={ai} answers={ai.id === ais.chat && aiUsable(ai)} />{CHEVRON}</>} onClick={() => open1(ai)} />
  );
  /** One that is not connected says what it is and what it costs, and its button says what comes next. */
  const offer = (ai: Ai) => (
    <ListRow key={ai.id} title={ai.name} line={ai.only !== undefined ? aiLine(ai) : ai.kind === "local" ? "Free, on your own computer" : ai.facts !== undefined && ai.facts.costs !== "" ? ai.facts.costs : ai.by} leading={<AiMark ai={ai} />} selected={open?.what === "ai" && open.id === ai.id}
      trailing={<><span className="text-sm font-medium text-text">{ai.installing === true ? "Being put in" : ai.state === "sign-in" ? "Sign in" : ai.state === "off" && ai.kind === "tool" ? "Not set up" : "Set up"}</span>{CHEVRON}</>} onClick={() => open1(ai)} />
  );
  const mine = ais.ais.filter(isMine), more = ais.ais.filter((a) => !isMine(a));
  const names = new Map(mine.map((a) => [a.id, a.name]));
  const shown = open?.what === "ai" ? ais.ais.find((a) => a.id === open.id) ?? null : null;
  const close = (): void => setOpen(null);
  return (
    <div className="flex min-w-0 flex-col gap-8">
      {stale !== null && <Wrong words={`This may be out of date. ${stale}`} />}
      {ais.damaged && <p role="alert" className="rounded-card border border-border bg-attention-bg px-4 py-3 text-md text-text">{AIS_DAMAGED}</p>}
      <PlansSection plans={plans} lost={lost} names={names} onChanged={setPlans} first={firstPlans} />
      <div className="columns-that-fit items-start gap-x-16 gap-y-8">
      <section className="flex min-w-0 flex-col">
        <SectionHeader title={AIS_MINE} />
        {mine.length === 0 ? <p className="text-md text-text-secondary">None yet. Sign in to a plan you have, or set up the free one on your own computer.</p> : <ListGroup label={AIS_MINE}>{mine.map(row)}</ListGroup>}
      </section>
      <section className="flex min-w-0 flex-col">
        <SectionHeader title={AIS_MORE} />
        <ListGroup label={AIS_MORE}>
          {more.map(offer)}
          <ListRow title={AIS_ADD} line={AIS_ADD_LINE} leading={<span aria-hidden className="flex size-8 items-center justify-center"><Plus className="size-5" strokeWidth={1.75} /></span>}
            trailing={CHEVRON} onClick={() => setOpen({ what: "add" })} />
        </ListGroup>
        {ais.door !== "open" && <p className="mt-2 text-sm text-text-secondary">{AIS_DOOR[ais.door]}</p>}
      </section>
      <section className="flex min-w-0 flex-col">
        <SectionHeader title={AIS_WHO} />
        <ListGroup label={AIS_WHO}>
          <ListRow title="Everyday chat" line={chatLine(ais)} leading={icon(MessageSquare)} trailing={CHEVRON} onClick={() => setOpen({ what: "choose" })} />
          <ListRow title="Building software" line={AIS_BUILDS} leading={icon(Hammer)} trailing={CHEVRON} onClick={() => openAddress("/work")} />
          <ListRow title={COMPARE_TITLE} line={COMPARE_LINE} leading={icon(Columns3)} trailing={CHEVRON} onClick={() => openAddress(COMPARE_PATH)} />
        </ListGroup>
      </section>
      <div className="flex min-w-0 flex-col gap-4">
      <UseSection billed={ais.ais.some((a) => a.billed === "use")} />
      <TextLink href={AIS_DOCS_HREF} out>{AIS_DOCS_LABEL}</TextLink>
      </div>
      </div>
      <ChooseSheet open={open?.what === "choose"} ais={ais} onClose={close} onChanged={onChanged} />
      <AddSheet open={open?.what === "add"} companies={ais.companies} start={open?.what === "add" ? open.company ?? null : null} onClose={close}
        onAdded={(id) => { onChanged(); setOpen({ what: "ai", id }); }} />
      <AiSheet ai={shown} ais={ais} onClose={close} onChanged={onChanged} onOpen={(id) => setOpen({ what: "ai", id })}
        comes={plans !== null && plans.routes.on && plans.routes.waits && plans.routes.reached && shown !== null && plans.tells.includes(shown.name) ? `${routesComes(plans.tells)} You can leave it out first, under ${LEFT_TITLE}.` : null} />
    </div>
  );
}

export function AisScreen({ first = null, firstPlans = null }: { first?: AisOpen; firstPlans?: PlansOpen }) {
  const online = useOnline();
  const { ais, error, loading, reload } = useAis(online);
  const slow = useShownLoading(loading && ais === null);
  if (!online && ais === null) return <Empty icon={CloudOff} title={SYSTEM_OFFLINE_TITLE}>{SYSTEM_OFFLINE_BODY}</Empty>;
  if (ais === null) return error !== null ? <ErrorState title={AIS_ERROR_TITLE} reason={error} onRetry={() => void reload()} /> : slow ? <SkeletonRows rows={6} label={AIS_LOADING} /> : null;
  return <AisView ais={ais} onChanged={() => void reload()} first={first} firstPlans={firstPlans} stale={error} />;
}
