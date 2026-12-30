// Mail that carries a key: a code to sign in with, or a link that sets a new password. No AI is told of it, whoever asks about what.
import type { Mail } from "./store.ts";

const ABOUT = /\b(?:one[- ]?time|single[- ]use|verification|security|sign[- ]?(?:in|on|up)|log[- ]?(?:in|on)|authentication|authorisation|authorization|access|confirmation|activation|recovery|reset|2-step|two-step|two-factor|backup)[- ](?:pass ?codes?|codes?|pass ?words?|pin|links?)\b|\b(?:otp|2fa|mfa|magic link|pass ?code)\b|\b(?:reset|change|forgot(?:ten)?|recover|set|new)\b.{0,30}\bpass ?words?\b|\bpass ?words?\b.{0,20}\b(?:reset|recovery)\b|\b(?:verify|confirm) your (?:e-?mail|identity|account|address|sign[- ]?in|log[- ]?in)\b|\b(?:bestätigungs|sicherheits|anmelde|zugangs|verifizierungs)code\b|\bcode de (?:vérification|sécurité|connexion|confirmation)\b|\bcódigo de (?:verificación|seguridad|acceso|verificação|segurança)\b|\bcodice di (?:verifica|sicurezza|accesso)\b|\bcode is\b|\byour code\b/i;
/** The word for a code, in the languages it is met in most, with something like one close by. */
const WORD = String.raw`(?<!\p{L})(?:pass)?(?:codes?|pins?|códigos?|codigos?|codice|codici|код[а-яё]{0,2}|пароль|kod|tan)(?!\p{L})|(?:验证|校验|动态|登录|安全|驗證|驗証|校驗|確認|認証)[码碼]|(?:認証|確認)(?:コード|番号)|인증 ?(?:번호|코드)`;
const NUMBER = String.raw`(?<![A-Z0-9])(?=[A-Z-]{0,8}\d)(?:\d{3}[- ]\d{3}|[A-Z0-9-]{4,10})(?![A-Z0-9])`;
const NEAR = new RegExp(`(?:${WORD})[^\\n]{0,40}${NUMBER}|${NUMBER}[^\\n]{0,40}(?:${WORD})`, "iu");
/** "Use 482913 to sign in", a password that is given, and a link that signs in by itself. */
const GIVEN = /\b(?:use|enter|type|geben sie|saisissez|introduce|введите)\s(?:the\s)?\d{3}[- ]?\d{1,5}(?!\d)|\b(?:temporary|initial|one-time)\s?pass ?(?:word|code)|\bpass ?(?:word|code)\s?(?::|is)\s?\S|\blink (?:below )?to (?:log|sign) ?in\b|\b(?:kennwort|passwort|mot de passe|contraseña|senha)\b.{0,30}(?:zurücksetzen|ändern|réinitialis|oublié|restablec|cambiar|redefin|:)|(?:zurücksetzen|réinitialis\p{L}{0,4}|restablec\p{L}{0,3}).{0,30}\b(?:kennworts?|passworts?|mot de passe|contraseña)|(?:сброс|восстанов|смен)\p{L}{0,8}\s.{0,20}парол|(?:重置|重設|修改)密[码碼]/iu;
/** Three to ten letters or digits with a digit among them, as a code stands in a text. */
const CODE = /(?<![\w-])(?=[A-Z-]{0,8}\d)(?:[A-Z0-9]{3,10}|\d{3}[- ]\d{3}|[A-Z]{1,2}-\d{4,8})(?![\w-])/;

// Words end somewhere, and languages don't. So a short mail from a stranger is also told by its shape: a number that stands by
// itself, as a code does, with nothing beside it that says it is a price, a date, a telephone, an order or a measure.
const SHORT = 1_200;
const LONE = /(?<![\p{L}\p{N}_#+@/€$£¥₹₺₪.,-])(?<!\d[ :])(?:\d{3,4}[- ]\d{3,4}|\d{4,8}|(?=[A-Z-]{0,9}\d)(?=[\d-]{0,9}[A-Z])(?:[A-Z0-9]{6,10}|[A-Z0-9]{3,5}-[A-Z0-9]{3,5}))(?![\p{L}\p{N}_/€$£¥₹₺₪%°-]|[.,:]\d| ?\d)/gu;
const YEAR = /^(?:19|20)\d\d(?:\d{4})?$/;
const BEFORE = /(?:[€$£¥₹₺₪№#+]|\b(?:eur|gbp|usd|chf|sek|nok|dkk|kr|pln|czk|ron|tel|telefon|phone|call|ring|mobile|fax|fon|order|invoice|booking|reservation|ticket|ref|reference|case|application|file|account|customer|parcel|tracking|flight|room|no|nr|num|number|nummer|bestellung|bestellnummer|rechnung|kundennummer|auftrag|commande|facture|pedido|factura|ordine|fattura|bestelling|factuur|ordre|zamówienie|faktura|about|around|over|under|since|until|by|in|from|year)\b)[^\p{L}\p{N}\n]{0,3}$/iu;
const AFTER = /^\s?(?:[€$£¥₹₺₪%°]|(?:eur|euros?|gbp|pounds?|usd|dollars?|chf|kr|sek|nok|dkk|pln|zł|kč|czk|lei|ron|tl|km|kg|g|m|m²|sqm|cm|mm|ml|l|kwh|miles|words|people|pieces|copies|units|euros|years|days|hours|uhr)(?![\p{L}]))/iu;
/** The digits of other scripts as 0 to 9: where each set begins. */
const ZEROS = [0x660, 0x6f0, 0x966, 0x9e6, 0xe50, 0xff10];
const digits = (text: string): string => text.replace(/\p{Nd}/gu, (c) => { const n = c.codePointAt(0)!, zero = ZEROS.find((z) => n >= z && n < z + 10); return zero === undefined ? c : String(n - zero); });

const A_ROOM = /\b(?:meeting|conference|webinar|event|access|dial[- ]?in)\s?(?:id|number|code|pin)\b.{0,40}\d/i;
/** The same words as one word, in the languages that build them so, and a telephone number that dials the meeting's number after its own. */
const BUILT = /\b(?:toegangs|vergader|pin|zugangs|zugriffs|einwahl|konferenz|meeting|adgangs|møde|möte|åtkomst|tilgangs|pass)[- ]?(?:codes?|kode[nr]?|kod(?:en)?|nummer|numret?|id)\b.{0,40}\d/iu, ONE_TAP = /\+\d[\d ()./-]{2,20},{1,4}\s?\*?\d{3}|\d[\d ()./-]{5,20},{2,4}\s?\*?\d{3}/;
/** Words a person wrote, without the lines that hold a code or a way in, such as the ones an invitation to a video meeting has. */
export function withoutCodes(text: string, holds = (l: string): boolean => [ABOUT, NEAR, GIVEN, A_ROOM, BUILT, ONE_TAP].some((r) => r.test(l))): string {
  const lines = text.split("\n");
  const out = new Set(lines.flatMap((l, i) => (holds(l) ? [i] : [])));
  // The code can stand on the line below its name.
  for (let i = 0; i + 1 < lines.length; i++) if (!out.has(i) && !out.has(i + 1) && lines[i]!.length + lines[i + 1]!.length < 200 && holds(`${lines[i]} ${lines[i + 1]}`)) { out.add(i); out.add(i + 1); }
  return lines.filter((_, i) => !out.has(i)).join("\n");
}

/** Many titles speak of codes and numbers: "Code review 1400", "Meeting number 12". Only what plainly gives a way in is taken for one. */
const inTitle = (l: string): boolean => [GIVEN, BUILT, ONE_TAP].some((r) => r.test(l)) || (/(?:\d[ -]?){4}/.test(l) && ABOUT.test(l)) || (/(?:\d[ -]?){6}/.test(l) && A_ROOM.test(l));
/** The same for words that stand on one line, such as where a meeting is: the part with the code is left out, and the rest stays. */
export function partsWithoutCodes(text: string, title = false): string {
  // An address can hold the signs that part the words, and its end can be the key to a room: it stays one piece.
  const whole = text.replace(/(?:https?:\/\/|www\.|[\w-]+(?:\.[\w-]+)+\/)\S*[^\s,;|()]/gi, (a) => a.replace(/[,;|()]/g, "%"));
  const parts = whole.split(/\s*[\n,;|()]\s*|\s+[–—-]\s+/).filter((p) => p !== "").join("\n"), left = title ? withoutCodes(parts, inTitle) : withoutCodes(parts);
  return left === parts ? text : left.split("\n").join(", ");
}

function holdsLone(text: string): boolean {
  const own = digits(text).replace(/(?:https?:\/\/|www\.)\S*/gi, " ");
  if (own.trim().length > SHORT) return false;
  const four = new Set<string>();
  let ends = false;
  for (const m of own.matchAll(LONE)) {
    const after = own.slice(m.index + m[0].length, m.index + m[0].length + 12);
    if (YEAR.test(m[0]) || BEFORE.test(own.slice(Math.max(0, m.index - 24), m.index)) || AFTER.test(after)) continue;
    if (m[0].length > 5 || (m[0].length === 5 && !/^ \p{Lu}\p{Ll}/u.test(after))) return true;
    if (m[0].length === 4) { four.add(m[0]); ends ||= /^\s*(?:[.!。]|\n|$)/u.test(after); }
  }
  // Four digits are met everywhere. They are a code only when there are no others, and the sentence ends with them.
  return four.size === 1 && ends;
}

/**
 * Whether a mail plainly is one. A machine's words are enough; of a person it takes the words in the subject and a code as well.
 * `known` is somebody the owner has written to: only of others the shape is enough.
 */
export function isKey(m: Pick<Mail, "person" | "about" | "text">, known = false): boolean {
  const all = `${m.about}\n${(m.text ?? "").slice(0, 3_000)}`;
  if (m.person ? NEAR.test(m.about) || (ABOUT.test(m.about) && CODE.test(all)) : [ABOUT, NEAR, GIVEN].some((r) => r.test(all))) return true;
  return !known && holdsLone(`${m.about}\n${m.text ?? ""}`);
}
