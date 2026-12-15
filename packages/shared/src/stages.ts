// The stages a job moves through. Every job starts at "requested".
export const STAGES = [
  "requested", "shaped", "authorised", "running", "verifying", "done",
  "needs-you", "cancelled", "failed",
] as const;
export type Stage = (typeof STAGES)[number];

// Which stage may follow which. Anything not listed is refused.
export const NEXT: Readonly<Record<Stage, readonly Stage[]>> = {
  requested: ["shaped", "needs-you", "cancelled"],
  shaped: ["authorised", "needs-you", "cancelled"],
  authorised: ["running", "needs-you", "cancelled"],
  running: ["verifying", "cancelled", "failed"],
  verifying: ["done", "failed", "needs-you"],
  "needs-you": ["shaped", "authorised", "cancelled"],
  done: [],
  cancelled: [],
  failed: [],
};

export const canMove = (from: Stage, to: Stage): boolean => NEXT[from].includes(to);

// The same thing in plain words, as shown on screen.
export const ON_SCREEN = ["Capture", "Shape", "Do", "Ship", "Learn"] as const;
