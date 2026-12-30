// Domains, who takes in mail for them, and what AGNTI should find: a server, or the first word of why there is none.
export const DOMAINS: readonly { domain: string; takers?: string[]; is: string }[] = [
  { domain: "gmail.com", is: "imap.gmail.com" }, { domain: "icloud.com", is: "imap.mail.me.com" }, { domain: "yahoo.co.uk", is: "imap.mail.yahoo.com" },
  { domain: "hotmail.co.uk", is: "Microsoft" }, { domain: "outlook.com", is: "Microsoft" }, { domain: "proton.me", is: "Proton" },
  { domain: "shop.example", takers: ["aspmx.l.google.com."], is: "imap.gmail.com" }, { domain: "firm.example", takers: ["firm-example.mail.protection.outlook.com"], is: "Microsoft" },
  // Names that only look like it.
  { domain: "fake.example", takers: ["google.com.evil.example", "notgoogle.com"], is: "unknown" }, { domain: "gmail.com.evil.example", is: "unknown" }, { domain: "none.example", is: "unknown" },
];
/** A mailbox that is known, and one that lets no program in. */
export const [KNOWN, CLOSED] = ["gmail.com", "hotmail.com"].map((d) => `sam@${d}`) as [string, string];
export const KNOWN_NAME = "Gmail";
export const CLOSED_HOST = "outlook.office365.com";
/** Who takes in mail for another company, for a domain whose answer changes. */
export const OTHER_TAKER = ["in1-smtp.messagingengine.com"];
/** One whose server wants the name before the @ first. */
export const NAME_FIRST = { address: ["sam", "icloud.com"].join("@"), keeper: "iCloud Mail", host: "imap.mail.me.com" };
/** A company's program whose own tools can't be switched off for sure, and one whose can. */
export const [LOOSE, CLOSED_IN] = ["google", "claude"] as [string, string];
