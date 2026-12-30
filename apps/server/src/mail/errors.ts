// Why a mailbox could not be read. Nothing the other side said is ever in here: it could hold the address or the password.

export type MailWhy = "away" | "slow" | "busy" | "refused" | "closed" | "not-mail" | "certificate" | "inside" | "strange" | "too-much" | "no-password" | "no-inbox";
export class MailError extends Error {
  readonly why: MailWhy;
  constructor(why: MailWhy) { super(`the mailbox could not be read: ${why}`); this.why = why; }
}

export const REFUSED = "The app password was refused. AGNTI doesn't try it again, so that your mail is not locked. Make a new one where you keep your mail, and type it here.";

/** Said while the owner is there and types it. */
export const REFUSED_NOW = "The app password was refused. Look whether it is whole, or make a new one where you keep your mail. Your ordinary password is not the right one here.";

export function mailWords(e: unknown): string {
  switch (e instanceof MailError ? e.why : "failed") {
    case "away": return "The mail server could not be reached. Check the network, and the server's name if you typed it.";
    case "slow": return "The mail server took too long to answer.";
    case "busy": return "The mail server is busy or has a problem of its own.";
    case "refused": return REFUSED;
    case "closed": return "This mail server lets no program in with a password.";
    case "not-mail": return "What answers there is not a mail server AGNTI can read. Check the server's name and the port, which is 993 almost everywhere.";
    case "certificate": return "The mail server could not prove who it is, so no password was sent. Check the server's name.";
    case "inside": return "That server is on this computer or on your own network. AGNTI reads mail from the internet only.";
    case "strange": return "The mail server gave an answer AGNTI doesn't understand.";
    case "too-much": return "The mail server sent more than AGNTI reads at once.";
    case "no-password": return "The app password of this mailbox is no longer on this computer, or others could read its file. Type it again.";
    case "no-inbox": return "The mail server has no inbox for this address.";
    default: return "It could not be read, and AGNTI does not know why.";
  }
}
