// The Choose notes sheet in every state, drawn from the real component with made-up data.
import { useEffect, useReducer } from "react";
import type { ReactNode } from "react";
import { ChooseNotesSheet } from "../choose-notes.tsx";
import { notesReducer, openNotes } from "../job-notes-model.ts";
import { starts, states } from "./choose-notes-data.ts";
import type { ChooseStart } from "./choose-notes-data.ts";

type ChooseState = (typeof states)[number];

function isOnline(state: ChooseState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

/** The real sheet over the real rules for ticking, so a tick in the gallery works as it does in the app. */
function Choosing({ start, online }: { start: ChooseStart; online: boolean }) {
  const [notes, tell] = useReducer(notesReducer, start.chosen, openNotes);
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return (
    <ChooseNotesSheet open chosen={notes.chosen} initialQuery={start.query} onClose={() => {}}
      onAdd={(note) => tell({ type: "add", note })} onTakeOut={(id) => tell({ type: "take-out", id })} />
  );
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => <Choosing start={starts[state.state]} online={isOnline(state)} />,
}));
