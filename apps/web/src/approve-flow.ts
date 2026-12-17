export type FlowState =
  | { step: "ready" }
  | { step: "asking-passkey" }
  | { step: "sending"; how: "passkey" | "session" }
  | { step: "done"; answer: "approve" | "decline" }
  | { step: "error"; words: string };

export type FlowEvent =
  | { type: "approve" | "decline"; passkeys: boolean }
  | { type: "passkey-ok" }
  | { type: "passkey-cancelled" }
  | { type: "passkey-failed"; words: string }
  | { type: "sent" }
  | { type: "send-failed"; words: string };

const answers = new WeakMap<FlowState, "approve" | "decline">();

function sending(how: "passkey" | "session", answer: "approve" | "decline"): FlowState {
  const state: FlowState = { step: "sending", how };
  answers.set(state, answer);
  return state;
}

export function nextStep(state: FlowState, event: FlowEvent): FlowState {
  switch (state.step) {
    case "ready": {
      if (event.type === "approve") {
        if (event.passkeys) return { step: "asking-passkey" };
        return sending("session", "approve");
      }
      if (event.type === "decline") {
        return sending("session", "decline");
      }
      return state;
    }
    case "asking-passkey": {
      if (event.type === "passkey-ok") {
        return sending("passkey", "approve");
      }
      if (event.type === "passkey-cancelled") {
        return { step: "ready" };
      }
      if (event.type === "passkey-failed") {
        return { step: "error", words: `Face ID did not work: ${event.words}` };
      }
      return state;
    }
    case "sending": {
      if (event.type === "sent") {
        const answer = answers.get(state) ?? "approve";
        return { step: "done", answer };
      }
      if (event.type === "send-failed") {
        return { step: "error", words: event.words };
      }
      return state;
    }
    case "done":
    case "error":
      return state;
  }
}
