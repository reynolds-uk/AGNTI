// The New job sheet's form: what it accepts, and how it turns into the body sent to the Record.

export interface NewJobForm {
  title: string;
  ask: string;
  lane: "research" | "build";
  pounds: string;
}

export type NewJobErrors = Partial<Record<"title" | "ask" | "pounds", string>>;

export type NewJobBody = {
  title: string;
  lane: "research" | "build";
  ask: string;
  budgetPence: number;
};

function penceFromPounds(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return 0;
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  const pounds = Number(whole === "" ? "0" : whole);
  if (!Number.isSafeInteger(pounds) || pounds > 50) return null;
  const pence = Number(fraction.padEnd(2, "0"));
  const total = pounds * 100 + pence;
  if (total > 5000) return null;
  return total;
}

export function checkNewJob(f: NewJobForm): { ok: true; body: NewJobBody } | { ok: false; errors: NewJobErrors } {
  const errors: NewJobErrors = {};
  const title = f.title.trim();
  const ask = f.ask.trim();

  if (title.length === 0) errors.title = "Give it a short title.";
  else if (title.length > 120) errors.title = "Keep the title under 120 characters.";

  if (ask.length === 0 || ask.length > 4000) errors.ask = "Say what the job should do.";

  const budgetPence = penceFromPounds(f.pounds);
  if (budgetPence === null) errors.pounds = "Enter an amount from £0 to £50.";

  if (Object.keys(errors).length > 0 || budgetPence === null) return { ok: false, errors };
  return { ok: true, body: { title, lane: f.lane, ask, budgetPence } };
}
