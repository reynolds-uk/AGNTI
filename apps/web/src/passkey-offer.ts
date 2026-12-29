// Whether to offer Face ID or Touch ID to somebody who has just typed a code: once on a device, and only where it would work.
import { api } from "./api.ts";
import { passkeysAvailable } from "./passkey.ts";

export const PASSKEY_OFFERED_KEY = "agnti.passkey.offered.v1";

export async function offerPasskey(): Promise<boolean> {
  try {
    // A passkey belongs to a secure address, and one that is there already signs this device in too.
    if (window.location.protocol !== "https:" || window.localStorage.getItem(PASSKEY_OFFERED_KEY) !== null) return false;
    if ((await api.session()).passkey !== false || !(await passkeysAvailable())) return false;
    window.localStorage.setItem(PASSKEY_OFFERED_KEY, "1");
    return true;
  } catch { return false; }
}
