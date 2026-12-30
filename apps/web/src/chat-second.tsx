// A second opinion in Chat: who wrote which answer, and the sheet that asks who else to put the question to.
import { AiMark } from "./ais-parts.tsx";
import { notesWords } from "./ais-model.ts";
import { capitalFirst } from "./capital-first.ts";
import { ANOTHER_TITLE, anotherLine, isLocal } from "./chat-second-model.ts";
import type { OtherAi } from "./chat-second-model.ts";
import type { Said } from "./chat-store.ts";
import { Sheet } from "./overlays.tsx";
import { ListGroup, ListRow } from "./ui.tsx";

/** Over each answer, once a question has more than one. */
export function WhoWrote({ name, line, note }: { name: string; line: string; note: string | null }) {
  return (
    <div className="mb-3 min-w-0">
      <h3 className="break-words text-lg text-text">{name}</h3>
      <p className="break-words text-sm text-text-tertiary">{capitalFirst(line)}{note !== null && <span className="text-text-secondary">. {note}</span>}</p>
    </div>
  );
}

export function AnotherSheet({ first, others, onClose, onPick }: { first: Said | null; others: readonly OtherAi[]; onClose: () => void; onPick: (ai: OtherAi) => void }) {
  return (
    <Sheet open={first !== null} title={ANOTHER_TITLE} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <ListGroup label={ANOTHER_TITLE}>
          {others.map((ai) => {
            const kind = isLocal(ai.id) ? "local" as const : "tool" as const;
            return <ListRow key={ai.id} title={ai.name} line={first?.web ? "Looks on the web" : notesWords({ kind, notes: ai.notes }).replace(/^./, (c) => c.toUpperCase())} leading={<AiMark ai={{ kind, name: ai.name }} />} onClick={() => onPick(ai)} />;
          })}
        </ListGroup>
        {first !== null && <p className="break-words text-sm text-text-secondary">{anotherLine(first)}</p>}
      </div>
    </Sheet>
  );
}
