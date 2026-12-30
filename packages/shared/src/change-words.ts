// What is happening to a change to a project's code, in plain words. Said by the list of all work and on the change's own page.
/** What is happening now, while it works. */
export function stepWords(c: { step: string; round: number; aiName: string }): string {
  const again = c.round > 1 ? `, try ${c.round} of 3` : "";
  switch (c.step) {
    case "packages": return "Fetching the packages your project needs";
    case "before": return "Running your checks on the code as it is";
    case "build": return c.round > 1 ? `${c.aiName} is putting right what the checks found${again}` : `${c.aiName} is changing the code`;
    case "checks": return `Running your checks on the change${again}`;
    default: return "Fetching the code";
  }
}
