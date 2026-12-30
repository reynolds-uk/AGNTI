// Mail that carries a key: a code to sign in with, or a link that sets a new password. No AI is told of it, whoever asks about what.
import type { Mail } from "./store.ts";

const ABOUT = /\b(?:one[- ]?time|single[- ]use|verification|security|sign[- ]?(?:in|on|up)|log[- ]?(?:in|on)|authentication|authorisation|authorization|access|confirmation|activation|recovery|reset|2-step|two-step|two-factor|backup)[- ](?:pass ?codes?|codes?|pass ?words?|pin|links?)\b|\b(?:otp|2fa|mfa|magic link|pass ?code)\b|\b(?:reset|change|forgot(?:ten)?|recover|set|new)\b.{0,30}\bpass ?words?\b|\bpass ?words?\b.{0,20}\b(?:reset|recovery)\b|\b(?:verify|confirm) your (?:e-?mail|identity|account|address|sign[- ]?in|log[- ]?in)\b|\b(?:bestätigungs|sicherheits|anmelde|zugangs|verifizierungs)code\b|\bcode de (?:vérification|sécurité|connexion|confirmation)\b|\bcódigo de (?:verificación|seguridad|acceso|verificação|segurança)\b|\bcodice di (?:verifica|sicurezza|accesso)\b|\bcode is\b|\byour code\b/i;
/** Three to ten letters or digits with a digit among them, as a code stands in a text. */
const CODE = /(?<![\w-])(?=[A-Z-]{0,8}\d)(?:[A-Z0-9]{3,10}|\d{3}[- ]\d{3}|[A-Z]{1,2}-\d{4,8})(?![\w-])/;

/** Whether a mail plainly is one. A machine's words are enough; of a person it takes the words in the subject and a code as well. */
export function isKey(m: Pick<Mail, "person" | "about" | "text">): boolean {
  const text = (m.text ?? "").slice(0, 3_000);
  return m.person ? ABOUT.test(m.about) && CODE.test(`${m.about}\n${text}`) : ABOUT.test(`${m.about}\n${text}`);
}
