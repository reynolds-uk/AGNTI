// "Your notes" under System: the copies of them, all of them as one file, and whether another AI app may read them.
import { useEffect, useRef, useState } from "react";
import { CloudOff } from "lucide-react";
import { ChoiceRow, Choices, CopyRow, TextLink, Wrong, useWork } from "./ais-parts.tsx";
import { api } from "./api.ts";
import { useCopyButton } from "./copy.ts";
import { useKeptPage } from "./kept-page.ts";
import { Dialog } from "./overlays.tsx";
import * as M from "./own-notes-model.ts";
import type { AppsView, CopiesView } from "./own-notes-model.ts";
import { RecordOutBlock } from "./record-out.tsx";
import { SYSTEM_OFFLINE_BODY, SYSTEM_OFFLINE_TITLE } from "./system-model.ts";
import { Button, Empty, ErrorState, SectionHeader, SkeletonRows, cx, useOnline, useShowSkeleton } from "./ui.tsx";

function Copies({ view, onView }: { view: CopiesView; onView: (v: CopiesView) => void }) {
  const { doing, wrong, run } = useWork(), now = new Date(), { other } = view;
  const act = (what: string, go: () => Promise<CopiesView>): void => { void run(what, async () => onView(await go())); };
  const line = M.diskLine(other, now);
  return (
    <section aria-label="Backups" className="flex min-w-0 flex-col">
      <SectionHeader title="Backups" />
      <div className="flex max-w-reading flex-col gap-6">
        <div className="flex flex-col items-start gap-3">
          <p className="text-md text-text-secondary">Every night AGNTI copies all your notes and conversations, and checks that the copy is whole.</p>
          <p role="status" className="text-md text-text">{M.copiesLine(view, now)}</p>
          <Button look="secondary" waiting={doing === "now"} onClick={() => act("now", () => api.copyNow())}>Make one now</Button>
        </div>
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-medium text-text">On another disk too</h3>
          {other.disk === null ? (
            <>
              <p className="text-md text-text-secondary">{view.disks.length === 0 ? "For the day this computer breaks or is stolen. Connect a disk to the computer AGNTI runs on, and it shows here." : "For the day this computer breaks or is stolen. Choose where AGNTI also puts a copy each night. It is not encrypted: whoever has the disk can read it."}</p>
              {view.disks.length === 0 ? <div><Button look="secondary" waiting={doing === "look"} onClick={() => act("look", () => api.copies())}>Look again</Button></div>
                : <Choices label="Another disk">{view.disks.map((d) => <ChoiceRow key={d.path} on={false} waiting={doing === d.path} title={d.name} line={M.freeWords(d.free)} onPick={() => act(d.path, () => api.copyTo(d.path))} />)}</Choices>}
            </>
          ) : (
            <>
              <p className="text-md font-medium text-text">{other.name}</p>
              <p role="status" className={cx("break-words text-md", line.bad ? "text-danger" : "text-text-secondary")}>{line.words}</p>
              <div className="-ml-5 lg:-ml-4"><Button look="quiet" waiting={doing === "stop"} onClick={() => act("stop", () => api.copyTo(null))}>Stop, or choose another</Button></div>
            </>
          )}
        </div>
        {wrong !== null && <Wrong words={wrong} />}
      </div>
    </section>
  );
}

function CopyButton({ text, children }: { text: string; children: string }) {
  const { label, announcement, copy } = useCopyButton(children);
  return <><Button look="secondary" onClick={() => void copy(text)}>{label}</Button><span role="status" className="sr-only">{announcement}</span></>;
}

function Apps({ view, onView }: { view: AppsView; onView: (v: AppsView) => void }) {
  const { doing, wrong, run } = useWork(), now = new Date();
  /** The key is here only until the page is left. */
  const [key, setKey] = useState<string | null>(null);
  const [asking, setAsking] = useState<"key" | null>(null);
  const address = `${window.location.origin}${view.path}`;
  const set = (what: string, o: Parameters<typeof api.appsSet>[0]): void => { void run(what, async () => { const v = await api.appsSet(o); onView({ ...v, key: null }); if (v.key !== null) setKey(v.key); if (!v.on) setKey(null); }); };
  return (
    <section aria-label={M.APPS_TITLE} className="flex min-w-0 flex-col">
      <SectionHeader title={M.APPS_TITLE} />
      <div className="flex max-w-reading flex-col gap-6">
        <p className="text-md text-text-secondary">{M.APPS_LINE}</p>
        {view.byFile ? (
          <p className="break-words text-md text-text">{view.on ? "It is on." : `It is off: ${view.reason}.`} This was set in the settings file on the computer AGNTI runs on, and is changed there.</p>
        ) : !view.on ? (
          <div><Button look="secondary" waiting={doing === "on"} onClick={() => set("on", { on: true })}>Turn it on</Button></div>
        ) : null}
        {view.on && (
          <>
            {key !== null && (
              <div className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4">
                <p className="text-md font-medium text-text">Copy this now. AGNTI doesn't show the key again.</p>
                <p className="text-md text-text-secondary">Paste it in the app's settings for MCP servers. Most apps take it as it is.</p>
                <div className="flex flex-wrap gap-2"><CopyButton text={M.appConfig(address, key)}>Copy for the app</CopyButton><CopyButton text={key}>Copy the key alone</CopyButton></div>
              </div>
            )}
            <CopyRow text={address} label="Address for the app" />
            {!view.byFile && (
              <div className="flex flex-col gap-2">
                <h3 className="text-sm font-medium text-text">What it may read</h3>
                <Choices label="What it may read">{M.OFFER_ROWS.map((o) => <ChoiceRow key={o.value} on={view.offers === o.value} waiting={doing === o.value} title={o.title} line={o.line} onPick={() => { if (view.offers !== o.value) set(o.value, { offers: o.value }); }} />)}</Choices>
              </div>
            )}
            <p className="text-md text-text-secondary">{M.readsLine(view, now)}</p>
            {!view.byFile && <div className="-ml-5 flex flex-wrap lg:-ml-4"><Button look="quiet" waiting={doing === "key"} onClick={() => setAsking("key")}>Make a new key</Button><Button look="danger-quiet" waiting={doing === "off"} onClick={() => set("off", { on: false })}>Turn it off</Button></div>}
          </>
        )}
        {wrong !== null && <Wrong words={wrong} />}
        <TextLink href={M.APPS_DOCS_HREF} out>How it works</TextLink>
      </div>
      <Dialog open={asking === "key"} title="Make a new key?" body="Every app that uses the old one stops reading your notes, until you give it the new one." action="Make a new key" cancel="Keep the old one"
        onCancel={() => setAsking(null)} onAction={() => { setAsking(null); set("key", { key: "new" }); }} />
    </section>
  );
}

export function NotesScreen() {
  const online = useOnline();
  const [copies, setCopies] = useKeptPage<CopiesView>("copies"), [apps, setApps] = useKeptPage<AppsView>("apps");
  const [lost, setLost] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const look = (): void => { void Promise.all([api.copies(), api.apps()]).then(([c, a]) => { if (live.current) { setCopies(c); setApps(a); setLost(null); } }).catch((e: unknown) => { if (live.current) setLost(e instanceof Error && e.message !== "" ? e.message : "This could not be read. Try again."); }); };
  useEffect(() => { if (online) look(); }, [online]);
  const skeleton = useShowSkeleton(copies === null && lost === null && online);
  if (copies === null || apps === null) {
    if (!online) return <Empty icon={CloudOff} title={SYSTEM_OFFLINE_TITLE}>{SYSTEM_OFFLINE_BODY}</Empty>;
    return lost !== null ? <ErrorState title="This page could not be loaded" reason={lost} onRetry={look} /> : skeleton ? <SkeletonRows rows={5} label="Loading" /> : null;
  }
  return (
    <div className="flex min-w-0 flex-col gap-12">
      <Copies view={copies} onView={setCopies} />
      <RecordOutBlock />
      <Apps view={apps} onView={setApps} />
    </div>
  );
}
