const MAX_INSTRUCTION_LENGTH = 2000;
const MAX_LAST_STEP_LENGTH = 200;

// Control characters other than tab (\t) and newline (\n).
const HIDDEN_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/**
 * Builds the prompt that redirects a running job to a new instruction from the owner.
 */
export function redirectPrompt(
  instruction: string,
  lastStep?: string,
): { ok: true; text: string } | { ok: false; error: string } {
  const trimmed = instruction.trim();

  if (trimmed.length === 0) {
    return { ok: false, error: "Write what the job should do instead." };
  }
  if (trimmed.length > MAX_INSTRUCTION_LENGTH) {
    return { ok: false, error: "Keep it under 2000 characters." };
  }
  if (HIDDEN_CHARACTERS.test(trimmed)) {
    return { ok: false, error: "Remove the hidden characters." };
  }

  let text = `New instruction from the owner. Stop what you are doing and do this instead:\n\n${trimmed}`;

  const step = lastStep?.trim();
  if (step) {
    text += `\n\n(You were at: ${step.slice(0, MAX_LAST_STEP_LENGTH)})`;
  }

  return { ok: true, text };
}
