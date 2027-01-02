// The words of the sheet for this device and the others. No React here, so they can be tested.
export const DEVICE_ANOTHER = "Sign in another device";
export const DEVICE_OTHERS = "Sign out the other devices";
export const DEVICE_LIST = "These devices sign in without a code";
export const removeWords = (name: string): string => `"${name}" will need a code to sign in again.`;
export const passkeyLine = (p: { addedAt: string; usedAt: string | null }, day: (d: Date) => string): string =>
  `Added ${day(new Date(p.addedAt))}. ${p.usedAt === null ? "Not used yet" : `Last used ${day(new Date(p.usedAt))}`}.`;
export const othersWords = (ended: number, apps = false): string => `${ended === 0 ? "No other device was signed in." : ended === 1 ? "The other device is signed out." : `The ${ended} other devices are signed out.`}${apps ? " Other AI apps can't read your notes any more." : ""}`;
