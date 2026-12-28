// Words for the sign-in a device offers, chosen from its browser description.

const IPHONE_OR_IPAD = /\b(?:iPhone|iPad)\b(?!\s+OS\b)/i;
const MAC = /\bMacintosh\b/i;

export function deviceWords(userAgent: string): string {
  if (IPHONE_OR_IPAD.test(userAgent)) return "Face ID";
  if (MAC.test(userAgent)) return "Touch ID";
  return "your device's sign-in";
}
