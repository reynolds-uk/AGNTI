// A question in Chat that is asked from a mail or an event: who is told of it, said over the box before anything is sent, and the
// ways on when the AI that answers may not see it.
import { useCallback, useEffect, useState } from "react";
import type { MouseEvent } from "react";
import { X } from "lucide-react";
import { openAddress } from "./address.ts";
import { api } from "./api.ts";
import type { ChatStatus } from "./chat-status.ts";
import { forThisLabel } from "./chat-web-model.ts";
import { PICKED_NOT_WEB, WHO_MAY, pickedLine, pickedLook, takeAwayLabel } from "./picked-model.ts";
import type { Picked, PickedAis, PickedLook } from "./picked-model.ts";
import { systemSectionHref } from "./system-hub-model.ts";
import { Button, cx } from "./ui.tsx";

/** Which AIs may be told of it, asked afresh whenever `since` changes. */
export function usePickedAis(picked: Picked | null, on: boolean, since?: unknown): { ais: PickedAis | null; lost: string | null; again: () => void } {
  const [got, setGot] = useState<{ id: string; ais: PickedAis | null; lost: string | null } | null>(null);
  const [tries, setTries] = useState(0);
  const again = useCallback(() => setTries((n) => n + 1), []);
  const id = picked === null ? null : `${picked.kind} ${picked.id}`;
  useEffect(() => {
    if (picked === null || id === null || !on) return;
    let live = true;
    void api.pickedAis(picked).then((ais) => { if (live) setGot({ id, ais, lost: null }); })
      .catch((e: unknown) => { if (live) setGot({ id, ais: null, lost: e instanceof Error && e.message !== "" ? e.message : "AGNTI could not say who may see it." }); });
    return () => { live = false; };
  }, [id, since, on, tries]);
  const mine = got?.id === id ? got : null;
  return { ais: mine?.ais ?? null, lost: mine?.lost ?? null, again };
}

/** Who gets the question in the box, or why nobody does yet. */
export function usePicked(picked: Picked | null, status: ChatStatus | null, named: string | null, online: boolean): { look: PickedLook | null; again: () => void } {
  const { ais, lost, again } = usePickedAis(picked, online, status);
  return { look: picked === null ? null : pickedLook(picked, ais, lost, status, named), again };
}

/** A press here leaves the box in focus, so that the keyboard of a phone stays open. */
const keepFocus = (e: MouseEvent): void => e.preventDefault();

export function PickedLine({ picked, look, fault, webOn, inProject, onUse, onAgain, onAway }: {
  picked: Picked; look: PickedLook; /** Why the question came back. */ fault: string | null; webOn: boolean; inProject: boolean; onUse: (id: string) => void; onAgain: () => void; onAway: () => void;
}) {
  const bad = look.kind === "gone" || fault !== null;
  return (
    <div onMouseDown={keepFocus} className={cx("min-w-0 pb-1 pl-3.5", inProject && "-mt-2")}>
      <div className="flex min-w-0 items-center gap-2">
        <p role={bad ? "alert" : "status"} className={cx("min-w-0 flex-1 break-words text-sm", bad ? "text-danger" : "text-text-secondary")}>
          {fault ?? pickedLine(picked, look)}
          {!bad && webOn && ` ${PICKED_NOT_WEB}`}
        </p>
        <button type="button" aria-label={takeAwayLabel(picked)} title={takeAwayLabel(picked)} onClick={onAway} className="answer-action size-11 shrink-0">
          <X aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
        </button>
      </div>
      {((look.kind === "no" && (look.others.length > 0 || look.door !== null)) || look.kind === "lost") && (
        <div className="flex flex-wrap items-center gap-2 pb-1 pt-1">
          {look.kind === "lost" && <Button look="secondary" onClick={onAgain}>Try again</Button>}
          {look.kind === "no" && look.others.map((a) => <Button key={a.id} look="secondary" onClick={() => onUse(a.id)}>{forThisLabel(a.name)}</Button>)}
          {look.kind === "no" && look.others.length === 0 && look.door !== null && <Button look="secondary" onClick={() => openAddress(systemSectionHref(look.door!))}>{WHO_MAY}</Button>}
        </div>
      )}
    </div>
  );
}
