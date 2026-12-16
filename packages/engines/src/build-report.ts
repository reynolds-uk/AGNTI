export interface ReportInput {
  title: string;
  verdict: "passed" | "failed";
  reasons: string[];
  touched: string[];
  outside: string[];
  frozen: { path: string; change: string }[];
  commands: { cmd: string; code: number | null; timedOut: boolean }[];
  spentPence: number;
  budgetPence: number;
  startedAt: string;
  endedAt: string;
}

function singleLine(text: string): string {
  return text.replaceAll("`", "'");
}

export function buildReport(r: ReportInput): string {
  const parts: string[] = [];

  parts.push(`# ${r.title}`);
  parts.push(r.verdict === "passed" ? "**Passed**" : "**Failed**");

  if (!(r.verdict === "passed" && r.reasons.length === 0)) {
    const lines = r.reasons.length > 0 ? r.reasons.map((reason) => `- ${reason}`) : ["None given."];
    parts.push(["## Why", ...lines].join("\n"));
  }

  const outside = new Set(r.outside);
  const files = r.touched.length > 0
    ? r.touched.map((path) => {
      const shown = `\`${singleLine(path)}\``;
      return `- ${shown}${outside.has(path) ? " (not allowed)" : ""}`;
    })
    : ["None changed."];
  parts.push(["## Files changed", ...files].join("\n"));

  const fixed = r.frozen.length > 0
    ? r.frozen.map((entry) => `- \`${singleLine(entry.path)}\`: ${entry.change}`)
    : ["None changed."];
  parts.push(["## Fixed tests", ...fixed].join("\n"));

  const checks = r.commands.length > 0
    ? r.commands.map((command) => {
      const state = command.timedOut
        ? "timed out"
        : command.code === 0
          ? "passed"
          : `failed (${command.code})`;
      return `- \`${singleLine(command.cmd)}\`: ${state}`;
    })
    : ["None run."];
  parts.push(["## Checks", ...checks].join("\n"));

  parts.push(["## Cost", `${r.spentPence}p of ${r.budgetPence}p`].join("\n"));
  parts.push(["## Time", `${r.startedAt} to ${r.endedAt}`].join("\n"));

  return parts.join("\n\n");
}
