// The home-screen hint in every state, drawn from the real components with made-up controls.
import type { ReactNode } from "react";
import { InstallHint, InstallHintSheet } from "../install-hint.tsx";
import type { InstallHintControl } from "../install-hint.tsx";
import { installOutcome } from "../install-model.ts";
import { ListGroup } from "../ui.tsx";
import { states } from "./install-hint-data.ts";
import type { InstallHintState } from "./install-hint-data.ts";

function controlFor(state: InstallHintState): InstallHintControl {
  return {
    state: installOutcome(state.input),
    open: state.open,
    openSheet: () => {},
    closeSheet: () => {},
    installNow: () => {},
  };
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => {
    const control = controlFor(state);
    if (!control.state.visible) {
      return (
        <div className="flex flex-col gap-3">
          <InstallHint control={control} />
          <InstallHintSheet control={control} />
          <p className="text-md text-text-secondary">{state.note}</p>
        </div>
      );
    }
    if (control.open) return <InstallHintSheet control={control} />;
    return (
      <ListGroup label="Account">
        <InstallHint control={control} />
      </ListGroup>
    );
  },
}));
