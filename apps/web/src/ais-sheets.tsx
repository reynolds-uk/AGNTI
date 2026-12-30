// The sheets of the AIs screen: choose who answers, one AI's own page, sign in, choose a model, and add one with a key.
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Check, ChevronRight, X } from "lucide-react";
import { addAi, aiModels, allowAi, changeAi, chooseForChat, takeAwayAi, signInAi, stopSignIn, testAi, tryAi } from "./ais-api.ts";
import type { Ai, AiCompany, AiPlan, AiPrice, AiProof, Ais } from "./ais-api.ts";
import {
  AIS_DOCS_HREF, AIS_DOCS_LABEL, AIS_DOOR, NOTES_PRIVATE, NOTES_SHARED, PRICE_LINE, aiLine, aiState, aiUsable, costSentence, matchModels, modelWords,
  PLANS_WITH_KEY, PROOF_TITLE, PROOF_WHAT, blindWords, companiesBy, notesQuestion, notesQuestionBody, planRead, proofWords, notesSentence, notesWords, priceWords, readTypedPrice, siteWords, offersSignIn, toolMissing,
} from "./ais-model.ts";
import { AiMark, ChoiceRow, Choices, CopyRow, Part, TextLink, TriedLine, Wrong, useWork } from "./ais-parts.tsx";
import { Dialog, Sheet } from "./overlays.tsx";
import { Button, Field, ListGroup, ListRow, Segmented } from "./ui.tsx";

const CHEVRON = <ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />;

/** Who answers in Chat. Used from Chat itself and from the AIs screen. */
export function ChooseSheet({ open, ais, onClose, onChanged, onMore }: {
  open: boolean; ais: Ais; onClose: () => void; onChanged: () => void; onMore?: () => void;
}) {
  const { doing, wrong, run, setWrong } = useWork();
  useEffect(() => { if (open) setWrong(null); }, [open]);
  const pick = async (ai: Ai): Promise<void> => {
    // Sent even when the list says it is chosen already: the list may be a moment old, and this decides where words go.
    const ok = await run(ai.id, () => chooseForChat(ai.id));
    onChanged();
    if (ok) onClose();
  };
  // An AI that is not set up is no choice, though Chat falls to the local one until somebody chooses.
  const ready = ais.ais.filter((a) => aiUsable(a) || (a.id === ais.chat && a.state !== "off"));
  return (
    <Sheet open={open} title="Who answers Chat" onClose={onClose} footer={onMore && <Button look="secondary" wide onClick={onMore}>Your AIs</Button>}>
      <div className="flex flex-col gap-4">
        <Choices label="Who answers Chat">
          {ready.map((ai) => (
            <ChoiceRow key={ai.id} on={ai.id === ais.chat} waiting={doing === ai.id} disabled={doing !== null && doing !== ai.id} title={ai.name}
              line={aiUsable(ai) ? notesWords(ai).replace(/^./, (c) => c.toUpperCase()) : aiState(ai).words} mark={<AiMark ai={ai} />} onPick={() => void pick(ai)} />
          ))}
        </Choices>
        {wrong !== null && <Wrong words={wrong} />}
        <p className="text-sm text-text-secondary">If the one you choose can't answer, Chat says so. It never asks another in its place.</p>
      </div>
    </Sheet>
  );
}

export function ModelPicker({ models, value, own, busy, onPick }: {
  models: readonly string[]; value: string | null; own: boolean; busy: string | null; onPick: (model: string | null) => void;
}) {
  const [typed, setTyped] = useState("");
  const { shown, more } = matchModels(models, typed, value);
  const name = typed.trim();
  // A list can leave out the very one that is wanted, so with a key a name can always be typed.
  const search = models.length > 8 || models.length === 0 || !own;
  return (
    <div className="flex flex-col gap-3">
      {search && (
        <Field label={models.length === 0 ? "The model's name" : "Find a model"} value={typed} onChange={(e) => setTyped(e.target.value)}
          autoCapitalize="none" autoCorrect="off" spellCheck={false}
          hint={models.length === 0 ? "This one gives no list. Copy the name from the company's site." : undefined} />
      )}
      {(shown.length > 0 || own || name !== "") && (
        <Choices label="Model">
          {own && name === "" && <ChoiceRow on={value === null} waiting={busy === "model:"} title="Its own choice" line="What the tool uses when nobody says" onPick={() => onPick(null)} />}
          {shown.map((m) => <ChoiceRow key={m} on={m === value} waiting={busy === `model:${m}`} title={m} onPick={() => onPick(m)} />)}
          {name !== "" && !models.includes(name) && <ChoiceRow on={false} waiting={busy === `model:${name}`} title={`Use "${name}"`} line={shown.length === 0 && models.length > 0 ? "Not in its list" : undefined} onPick={() => onPick(name)} />}
        </Choices>
      )}
      {more > 0 && <p className="text-sm text-text-secondary">And {more} more. Type to find one.</p>}
    </div>
  );
}

/** What it costs, in the two numbers a company's price page gives. */
function PriceForm({ price, busy, onSave }: { price: AiPrice | null; busy: boolean; onSave: (price: AiPrice) => void }) {
  const [sent, setSent] = useState(price === null ? "" : String(price.in));
  const [written, setWritten] = useState(price === null ? "" : String(price.out));
  const typed = readTypedPrice(sent, written);
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (typed !== null) onSave(typed); }}>
      <p className="text-md text-text-secondary lg:text-sm">{PRICE_LINE}</p>
      <div className="flex gap-3">
        <div className="min-w-0 flex-1"><Field label="Input, in dollars" inputMode="decimal" autoComplete="off" value={sent} onChange={(e) => setSent(e.target.value)} /></div>
        <div className="min-w-0 flex-1"><Field label="Output, in dollars" inputMode="decimal" autoComplete="off" value={written} onChange={(e) => setWritten(e.target.value)} /></div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" look="primary" waiting={busy} disabled={typed === null}>Save it</Button>
        <Button look="quiet" onClick={() => onSave({ in: 0, out: 0 })}>It costs nothing</Button>
      </div>
    </form>
  );
}

function SignInCode({ ai, onDone }: { ai: Ai; onDone: () => void }) {
  const { doing, wrong, setWrong, run } = useWork();
  const [shown, setShown] = useState<{ url: string; code: string } | null>(null);
  const shownRef = useRef(false);
  shownRef.current = shown !== null;
  // While the code is on the screen, look every few seconds whether the sign-in is finished.
  useEffect(() => {
    if (shown === null) return;
    const timer = window.setInterval(onDone, 4_000);
    const spent = window.setTimeout(() => { setShown(null); setWrong("That code has run out. Ask for a new one."); }, 15 * 60_000);
    return () => { window.clearInterval(timer); window.clearTimeout(spent); };
  }, [shown !== null]);
  useEffect(() => () => { if (shownRef.current) void stopSignIn(ai.id); }, [ai.id]);
  if (shown === null) return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-md text-text-secondary">You sign in on {ai.by}'s own page. AGNTI never sees your password.</p>
      <Button look="primary" waiting={doing !== null} onClick={() => void run("code", async () => setShown(await signInAi(ai.id)))}>Sign in with {ai.by}</Button>
      {wrong !== null && <Wrong words={wrong} />}
    </div>
  );
  return (
    <ol className="flex flex-col gap-4 text-md text-text">
      <li className="flex flex-col gap-2">
        <span>1. Copy this code. It works once, for 15 minutes.</span>
        <CopyRow text={shown.code} label="Your sign-in code" />
      </li>
      <li className="flex flex-col items-start gap-1">
        <span>2. Open {ai.by}'s page and put it in.</span>
        <TextLink href={shown.url} out>Open {siteWords(shown.url)}</TextLink>
      </li>
      <li role="status" className="text-text-secondary">Waiting for you to finish there. This page changes by itself.</li>
    </ol>
  );
}

/** What it showed in the test that every AI has to pass before it works with nobody watching. */
function ProofPart({ ai, proof, onChanged }: { ai: Ai; proof: AiProof; onChanged: () => void }) {
  const { doing, wrong, run } = useWork();
  const [asking, setAsking] = useState(false);
  const testing = proof.state === "testing";
  // While it is tested, look every few seconds how far it is.
  useEffect(() => {
    if (!testing) return;
    const timer = window.setInterval(() => { if (!document.hidden) onChanged(); }, 3_000);
    return () => window.clearInterval(timer);
  }, [testing]);
  const does = async (name: string, work: () => Promise<unknown>): Promise<void> => { await run(name, async () => { await work(); }); onChanged(); };
  const missed = proof.tests.filter((t) => !t.ok), blind = blindWords(proof);
  return (
    <Part title={PROOF_TITLE}>
      <p role="status" className="text-md text-text">{proofWords(ai, proof)}</p>
      {proof.problem !== null && !testing && <Wrong words={proof.problem} />}
      {proof.tests.length > 0 && !testing && (
        <ul aria-label="The test" className="flex flex-col gap-2 text-md lg:text-sm">
          {proof.tests.map((t) => <li key={t.shows} className="flex items-start gap-2 text-text-secondary"><span className="flex h-6 shrink-0 items-center lg:h-5">{t.ok ? <Check aria-hidden className="size-4 text-ok" strokeWidth={2} /> : <X aria-hidden className="size-4 text-danger" strokeWidth={2} />}</span><span className="min-w-0 break-words"><span className="sr-only">{t.ok ? "Passed: " : "Not passed: "}</span>{t.shows}</span></li>)}
        </ul>
      )}
      {missed.length > 0 && !testing && (
        <details className="text-md text-text-secondary lg:text-sm">
          <summary className="flex min-h-tap cursor-pointer items-center text-text">What it answered where it went wrong</summary>
          <ul className="flex flex-col gap-3">{missed.map((t) => <li key={t.shows}><p className="text-text">{t.shows}</p><p className="whitespace-pre-wrap break-words">{t.said === "" ? "Nothing" : t.said}</p></li>)}</ul>
        </details>
      )}
      {blind !== null && <p className="text-md text-text-secondary lg:text-sm">{blind}</p>}
      {!testing && (
        <div className="flex flex-wrap gap-2">
          <Button look="secondary" waiting={doing === "test"} onClick={() => void does("test", () => testAi(ai.id))}>{proof.tests.length === 0 ? "Test it" : "Test it again"}</Button>
          {proof.state === "failed" && <Button look="quiet" waiting={doing === "allow"} onClick={() => setAsking(true)}>Let it work anyway</Button>}
          {proof.state === "allowed" && <Button look="quiet" waiting={doing === "allow"} onClick={() => void does("allow", () => allowAi(ai.id, false))}>Don't let it work by itself</Button>}
        </div>
      )}
      <p className="text-md text-text-secondary lg:text-sm">{PROOF_WHAT}</p>
      {wrong !== null && <Wrong words={wrong} />}
      <Dialog open={asking} title={`Let ${ai.name} work by itself?`} body={`It did not pass: ${missed.map((t) => t.shows.replace(/^./, (c) => c.toLowerCase())).join("; ")}. What it writes in your standing jobs and summaries may be wrong in that way, with nobody watching.`} action="Let it" cancel="Not yet"
        onCancel={() => setAsking(false)} onAction={() => { setAsking(false); void does("allow", () => allowAi(ai.id, true)); }} />
    </Part>
  );
}

type Look = "home" | "model";

export function AiSheet({ ai, ais, onClose, onChanged }: { ai: Ai | null; ais: Ais; onClose: () => void; onChanged: () => void }) {
  const { doing, wrong, run, setWrong } = useWork();
  const [look, setLook] = useState<Look>("home");
  const [models, setModels] = useState<string[]>([]);
  const [prices, setPrices] = useState<Record<string, AiPrice>>({});
  const [pricing, setPricing] = useState(false);
  const [asking, setAsking] = useState<"notes" | "away" | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  useEffect(() => { setLook("home"); setAsking(null); setNewKey(null); setAgreed(false); setPricing(false); setWrong(null); }, [ai?.id]);
  if (ai === null) return <Sheet open={false} title="" onClose={onClose}>{null}</Sheet>;
  const answers = ai.id === ais.chat;
  const usable = aiUsable(ai);
  const plan = ais.companies.find((c) => c.id === ai.company)?.plan;
  const change = async (name: string, o: Parameters<typeof changeAi>[1]): Promise<boolean> => {
    const ok = await run(name, () => changeAi(ai.id, o));
    // Also when it failed: the answer may have been lost and not the change, and this says who may read the notes.
    onChanged();
    return ok;
  };
  const openModels = async (): Promise<void> => {
    if (ai.kind !== "key") { setModels(ai.models); setLook("model"); return; }
    if (await run("models", async () => { const m = await aiModels(ai.id); setModels(m.models); setPrices(m.prices); })) setLook("model");
  };
  const close = (): void => { if (look === "model") { setLook("home"); return; } onClose(); };
  const saveKey = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (newKey !== null && await change("key", { key: newKey, ...(plan === undefined ? {} : { agreed }) })) setNewKey(null);
  };

  const footer = look === "model" ? undefined : usable ? (
    <>
      {!answers && <Button look="primary" wide waiting={doing === "chat"} onClick={() => void run("chat", () => chooseForChat(ai.id)).then((ok) => { if (ok) onChanged(); })}>Use it for Chat</Button>}
      <Button look="secondary" wide waiting={doing === "try"} onClick={() => void run("try", async () => { await tryAi(ai.id); }).then(onChanged)}>Try it</Button>
    </>
  ) : undefined;

  return (
    <>
    <Sheet open title={look === "model" ? `${ai.name}: model` : ai.name} onClose={close} footer={footer}>
      {look === "model" ? (
        <div className="flex flex-col gap-3">
          <ModelPicker models={models} value={ai.model} own={ai.kind === "tool" && ai.needsModel !== true} busy={doing}
            onPick={(m) => void change(`model:${m ?? ""}`, { model: m, ...(m !== null && ai.kind === "key" && ai.outside && prices[m] ? { price: prices[m] } : {}) }).then((ok) => { if (ok) setLook("home"); })} />
          {wrong !== null && <Wrong words={wrong} />}
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            {answers && usable && <p className="text-md font-medium text-text">Answers Chat now.</p>}
            <p className="text-md text-text-secondary">{costSentence(ai)}</p>
            {ai.note !== null && <p className="text-md text-text-secondary">{ai.note}</p>}
            {ai.tried !== null && usable && <TriedLine tried={ai.tried} />}
            {wrong !== null && <Wrong words={wrong} />}
          </div>

          {ai.kind === "tool" && ai.state === "off" && (
            <Part title="Not set up yet"><p className="text-md text-text-secondary">{AIS_DOOR[ais.door === "closed" ? "closed" : "not-set-up"]}</p></Part>
          )}
          {ai.kind === "local" && ai.state === "off" && (
            <Part title="Not set up yet"><p className="text-md text-text-secondary">It needs a model server on the computer AGNTI runs on, with one model in it. The guide has the steps.</p></Part>
          )}
          {ai.state === "not-installed" && (
            <Part title="Get its tool">
              <p className="text-md text-text-secondary">{toolMissing(ai)}</p>
              {ai.page !== null && <TextLink href={ai.page} out>{ai.by}'s own page</TextLink>}
              <div><Button look="secondary" onClick={onChanged}>Look again</Button></div>
            </Part>
          )}
          {ai.signIn !== null && offersSignIn(ai) && (
            <Part title="Sign in">
              {ai.signIn.how === "code" ? <SignInCode ai={ai} onDone={onChanged} /> : (
                <div className="flex flex-col gap-3">
                  <p className="text-md text-text-secondary">{ai.state === "sign-in" ? `${ai.by} asks you to sign in on the computer itself.` : `${ai.name} does not say whether it is signed in. You do that once, on the computer itself.`} There, in Terminal, run:</p>
                  <CopyRow text={ai.signIn.command} label="The line to run" />
                  <div><Button look="secondary" onClick={onChanged}>I've signed in</Button></div>
                </div>
              )}
            </Part>
          )}

          {(usable || ai.state === "needs-model" || ai.state === "needs-price") && (
            <Part title="Your notes">
              {ai.kind !== "local" && (
                <Segmented label="Your notes" value={ai.notes ? "shared" : "private"} options={[{ value: "private", label: NOTES_PRIVATE }, { value: "shared", label: NOTES_SHARED }]}
                  onChange={(v) => { if (v === "shared" && !ai.notes) setAsking("notes"); else if (v === "private" && ai.notes) void change("notes", { notes: false }); }} />
              )}
              <p className="text-md text-text-secondary lg:text-sm">{notesSentence(ai)}</p>
            </Part>
          )}

          {(usable || ai.state === "needs-model" || ai.state === "needs-price") && (
            <Part title="Model">
              <ListGroup label="Model">
                {ai.kind === "local" ? <ListRow title={modelWords(ai)} line="Changed under Settings, Chat model" /> : (
                  <ListRow title={modelWords(ai)} trailing={CHEVRON} onClick={() => void openModels()} line={doing === "models" ? "Asking which it has" : undefined} />
                )}
              </ListGroup>
            </Part>
          )}

          {ai.price !== undefined && ai.state !== "needs-model" && (
            <Part title="What it costs">
              {ai.state === "needs-price" || pricing
                ? <PriceForm key={`${ai.id}:${ai.model}`} price={ai.price} busy={doing === "price"} onSave={(price) => void change("price", { price }).then((ok) => { if (ok) setPricing(false); })} />
                : <ListGroup label="What it costs"><ListRow title={priceWords(ai.price)} line="For a million tokens" trailing={CHEVRON} onClick={() => setPricing(true)} /></ListGroup>}
            </Part>
          )}

          {ai.proof !== undefined && usable && <ProofPart ai={ai} proof={ai.proof} onChanged={onChanged} />}

          {ai.kind === "key" && (
            <Part title="Key">
              {newKey === null ? (
                <div className="flex flex-wrap gap-2">
                  <Button look="secondary" onClick={() => setNewKey("")}>Put in a new key</Button>
                  <Button look="danger-quiet" onClick={() => setAsking("away")}>Take it away</Button>
                </div>
              ) : (
                <form onSubmit={(e) => void saveKey(e)} className="flex flex-col gap-3">
                  <Field label="New key" type="password" autoComplete="off" value={newKey} onChange={(e) => setNewKey(e.target.value)} hint="It is tried with one short question. The old one stays unless the new one answers." />
                  {plan !== undefined && <MadeThisWay plan={plan} on={agreed} onChange={setAgreed} />}
                  <div className="flex gap-2">
                    <Button type="submit" look="primary" disabled={newKey.trim() === "" || (plan !== undefined && !agreed)} waiting={doing === "key"}>Save it</Button>
                    <Button look="quiet" onClick={() => setNewKey(null)}>Cancel</Button>
                  </div>
                </form>
              )}
            </Part>
          )}
          {(ai.state === "off" || ai.state === "not-installed") && <TextLink href={AIS_DOCS_HREF} out>{AIS_DOCS_LABEL}</TextLink>}
        </div>
      )}
    </Sheet>
    {/* Beside the sheet and not inside it: Esc on a question closes the question alone. */}
    <Dialog open={asking === "notes"} title={notesQuestion(ai)} body={notesQuestionBody(ai)} action="Let it read them" cancel="Keep them private"
      onCancel={() => setAsking(null)} onAction={() => { setAsking(null); void change("notes", { notes: true }); }} />
    <Dialog open={asking === "away"} danger title={`Take ${ai.name} away?`} action="Take it away" cancel="Keep it"
      body={`Its key is taken off your computer. The key still works at ${ai.by} until you cancel it there.${answers ? " Chat goes back to the local AI." : ""}`}
      onCancel={() => setAsking(null)} onAction={() => { setAsking(null); void run("away", () => takeAwayAi(ai.id)).then((ok) => { if (ok) { onClose(); onChanged(); } }); }} />
    </>
  );
}

/** The owner says that the key can't cost more than the plan. */
function MadeThisWay({ plan, on, onChange }: { plan: AiPlan; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-tap cursor-pointer items-start gap-3 text-md text-text">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-5 shrink-0 accent-accent" />
      <span className="min-w-0 break-words">I have done this: {plan.key}{plan.rules.length > 0 && " I keep to the plan's own rules."}</span>
    </label>
  );
}

/** What a plan gives and asks, before a key is pasted. */
function PlanFacts({ plan }: { plan: AiPlan }) {
  return (
    <div className="flex flex-col gap-3">
      <dl className="flex flex-col gap-3 text-md">
        {([["Price", plan.costs], ["What it gives", plan.gives], ["Models", plan.models]] as const).map(([name, what]) => <div key={name}><dt className="text-sm text-text-secondary">{name}</dt><dd className="break-words text-text">{what}</dd></div>)}
      </dl>
      {plan.rules.map((r) => <p key={r} className="break-words rounded-card border border-border bg-attention-bg px-4 py-3 text-md text-text">{r}</p>)}
      <p className="text-sm text-text-tertiary">{planRead(plan)}{plan.page !== null && <> <TextLink href={plan.page} out>{siteWords(plan.page)}</TextLink></>}</p>
    </div>
  );
}

/** Add an AI with a key: choose the company, paste the key, choose a model. */
export function AddSheet({ open, companies, onClose, onAdded, start = null }: {
  open: boolean; companies: readonly AiCompany[]; onClose: () => void; onAdded: (id: string) => void; start?: string | null;
}) {
  const { doing, wrong, run, setWrong } = useWork();
  const [company, setCompany] = useState<string | null>(start);
  const [address, setAddress] = useState("");
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [added, setAdded] = useState<{ id: string; models: string[]; prices: Record<string, AiPrice> } | null>(null);
  useEffect(() => { if (open) { setCompany(start); setAddress(""); setName(""); setKey(""); setAgreed(false); setAdded(null); setWrong(null); } }, [open]);
  const chosen = companies.find((c) => c.id === company) ?? null;
  const other = company === "other";
  const close = (): void => {
    if (added !== null) { onAdded(added.id); return; }
    if (company !== null && start === null) { setCompany(null); setKey(""); setAgreed(false); setWrong(null); return; }
    onClose();
  };
  const connect = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (doing !== null) return;
    await run("add", async () => {
      const made = await addAi({ company: other ? null : company, key, ...(other ? { address, name } : {}), ...(chosen?.plan === undefined ? {} : { agreed }) });
      setKey("");
      setAdded(made);
    });
  };
  const useModel = async (model: string | null): Promise<void> => {
    if (added === null || model === null) return;
    if (await run(`model:${model}`, async () => { const price = added.prices[model]; await changeAi(added.id, { model, ...(price === undefined ? {} : { price }) }); await tryAi(added.id); })) onAdded(added.id);
  };
  const title = added !== null ? "Choose its model" : company === null ? "Add an AI" : other ? "Another AI" : chosen?.name ?? "Add an AI";
  return (
    <Sheet open={open} title={title} onClose={close}>
      {added !== null ? (
        <div className="flex flex-col gap-3">
          <p className="text-md text-text-secondary">The key is kept on your own computer, and is never shown again. Choose a model, and it is tried.</p>
          <ModelPicker models={added.models} value={null} own={false} busy={doing} onPick={(m) => void useModel(m)} />
          {doing !== null && <p role="status" className="text-sm text-text-secondary">Asking it one short question, to see that it answers.</p>}
          {wrong !== null && <Wrong words={wrong} />}
        </div>
      ) : company === null ? (
        <div className="flex flex-col gap-4">
          {companiesBy(companies).map((g) => (
            <Part key={g.title} title={g.title}>
              <ListGroup label={g.title}>
                {g.all.map((c) => <ListRow key={c.id} title={c.name} line={c.plan === undefined ? undefined : c.plan.not !== null ? "Can't be used from AGNTI" : c.plan.costs} leading={<AiMark ai={{ kind: "key", name: c.name }} />} trailing={CHEVRON} onClick={() => setCompany(c.id)} />)}
                {g.other && <ListRow title="Another AI" line="Any with a key and an address" leading={<AiMark ai={{ kind: "key", name: "+" }} />} trailing={CHEVRON} onClick={() => setCompany("other")} />}
              </ListGroup>
            </Part>
          ))}
          <p className="text-sm text-text-secondary">{PLANS_WITH_KEY}</p>
        </div>
      ) : chosen?.plan !== undefined && chosen.plan.not !== null ? (
        <div className="flex flex-col gap-4">
          <p role="alert" className="break-words text-md text-text">{chosen.plan.not}</p>
          <PlanFacts plan={chosen.plan} />
        </div>
      ) : (
        <form onSubmit={(e) => void connect(e)} className="flex flex-col gap-4">
          {other && (
            <>
              <Field label="Address" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="https://" value={address}
                onChange={(e) => setAddress(e.target.value)} hint="From the company's guide. Most give one that ends in /v1." />
              <Field label="What to call it" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} hint="Leave it empty to use the site's name." />
            </>
          )}
          {chosen?.plan !== undefined && <PlanFacts plan={chosen.plan} />}
          {chosen?.note !== undefined && <p className="break-words text-md text-text-secondary">{chosen.note}</p>}
          {chosen !== null && (
            <TextLink href={chosen.keyPage} out>Get a key at {siteWords(chosen.keyPage)}</TextLink>
          )}
          {chosen?.plan !== undefined && (
            <MadeThisWay plan={chosen.plan} on={agreed} onChange={setAgreed} />
          )}
          <Field label="Key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)}
            hint={other ? "Leave it empty if it asks for none." : undefined} />
          {wrong !== null && <Wrong words={wrong} />}
          <Button type="submit" look="primary" wide waiting={doing === "add"} disabled={other ? address.trim() === "" : key.trim() === "" || (chosen?.plan !== undefined && !agreed)}>Connect</Button>
          <p className="text-sm text-text-secondary">{chosen?.plan !== undefined ? "" : `${chosen?.name ?? "The company"} bills you for each use. `}Your notes stay private unless you say otherwise.</p>
        </form>
      )}
    </Sheet>
  );
}

export { aiLine };
