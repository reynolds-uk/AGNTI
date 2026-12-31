// The code of a project in Chat: the switch in the box, and the line over it that says who is shown what.
import type { MouseEvent } from "react";
import { Code2 } from "lucide-react";
import { ADD_CODE_LABEL, CODE_LABEL, CODE_OFF_LABEL, codeLine } from "./chat-code-model.ts";
import type { CodeLook } from "./chat-code-model.ts";
import type { ChatProject } from "./chat-store.ts";
import { forThisLabel } from "./chat-web-model.ts";
import { Switch } from "./chat-web.tsx";
import { Button, cx, fieldBase } from "./ui.tsx";

/** A press here leaves the box in focus, so that the keyboard of a phone stays open. */
const keepFocus = (e: MouseEvent): void => { if (!(e.target instanceof HTMLSelectElement)) e.preventDefault(); };
/** More than this many are chosen from a list. */
const FEW = 4;

export function CodeSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return <Switch on={on} onChange={onChange} icon={Code2} label={CODE_LABEL} says="Look in a project's code" />;
}

/** What happens to the next question, said before it is sent. */
export function CodeLine({ look, inProject, onProject, onUse, onAdd, onOff }: {
  look: CodeLook; inProject: boolean; onProject: (p: ChatProject) => void; onUse: (id: string) => void; onAdd: () => void; onOff: () => void;
}) {
  return (
    <div onMouseDown={keepFocus} className={cx("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 pb-1 text-sm", inProject ? "-mt-2 pl-3.5" : "px-3 pt-1")}>
      <p role="status" className="min-w-0 break-words text-text-secondary">{codeLine(look)}</p>
      {look.kind === "which" && (look.others.length <= FEW
        ? look.others.map((p) => <Button key={p.id} look="secondary" onClick={() => onProject(p)}>{p.name}</Button>)
        : (
          <select aria-label="Whose code" value="" className={cx(fieldBase, "h-tap w-auto border-border-control")}
            onChange={(e) => { const p = look.others.find((x) => String(x.id) === e.target.value); if (p) onProject(p); }}>
            <option value="">Choose a project</option>
            {look.others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        ))}
      {look.kind === "which" && (look.project !== null || look.others.length === 0) && <Button look="secondary" onClick={onAdd}>{look.project === null ? "Add one" : ADD_CODE_LABEL}</Button>}
      {look.kind === "offer" && look.others.map((a) => <Button key={a.id} look="secondary" onClick={() => onUse(a.id)}>{forThisLabel(a.name)}</Button>)}
      {look.kind === "nobody" && <Button look="secondary" onClick={onOff}>{CODE_OFF_LABEL}</Button>}
    </div>
  );
}
