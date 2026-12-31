// T12-10: the app's passkey helpers.
// The browser's passkey calls take and give binary data; the server speaks base64url JSON.

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const LOOKUP = new Map<string, number>();
for (let i = 0; i < ALPHABET.length; i += 1) LOOKUP.set(ALPHABET[i], i);

export function toBase64url(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let out = "";
  for (let i = 0; i < u8.length; i += 3) {
    const a = u8[i];
    const b = i + 1 < u8.length ? u8[i + 1] : 0;
    const c = i + 2 < u8.length ? u8[i + 2] : 0;
    out += ALPHABET[a >> 2];
    out += ALPHABET[((a & 3) << 4) | (b >> 4)];
    if (i + 1 < u8.length) out += ALPHABET[((b & 15) << 2) | (c >> 6)];
    if (i + 2 < u8.length) out += ALPHABET[c & 63];
  }
  return out;
}

export function fromBase64url(s: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("bad base64url character");
  if (s.length % 4 === 1) throw new Error("bad base64url length");
  const out = new Uint8Array(Math.floor((s.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let index = 0;
  for (const ch of s) {
    const digit = LOOKUP.get(ch);
    if (digit === undefined) throw new Error("bad base64url character");
    value = (value << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[index] = (value >> bits) & 255;
      index += 1;
    }
  }
  return out.slice(0, index);
}

export function createOptions(o: {
  challenge: string;
  userId: string;
  userName: string;
  rpId: string;
  rpName: string;
}): CredentialCreationOptions {
  return {
    publicKey: {
      challenge: fromBase64url(o.challenge),
      rp: { id: o.rpId, name: o.rpName },
      user: { id: fromBase64url(o.userId), name: o.userName, displayName: o.userName },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      // Kept by the device itself, or it could not sign in: nobody is named when it is asked for.
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      attestation: "none",
      timeout: 60000,
    },
  };
}

export function getOptions(o: {
  challenge: string;
  rpId: string;
  credentialIds: string[];
}): CredentialRequestOptions {
  return {
    publicKey: {
      challenge: fromBase64url(o.challenge),
      rpId: o.rpId,
      allowCredentials: o.credentialIds.map((id) => ({
        type: "public-key",
        id: fromBase64url(id),
      })),
      userVerification: "required",
      timeout: 60000,
    },
  };
}

export function registrationJson(c: PublicKeyCredential): {
  id: string;
  clientDataJSON: string;
  attestationObject: string;
} {
  const response = c.response as AuthenticatorAttestationResponse;
  return {
    id: c.id,
    clientDataJSON: toBase64url(response.clientDataJSON),
    attestationObject: toBase64url(response.attestationObject),
  };
}

export function assertionJson(c: PublicKeyCredential): {
  id: string;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
} {
  const response = c.response as AuthenticatorAssertionResponse;
  return {
    id: c.id,
    clientDataJSON: toBase64url(response.clientDataJSON),
    authenticatorData: toBase64url(response.authenticatorData),
    signature: toBase64url(response.signature),
  };
}

/** Whether a host is an address of numbers, such as 127.0.0.1. No browser lets a passkey be made for one. */
export const isNumbered = (host: string): boolean => /^[\d.]+$/.test(host) || host.includes(":");

export async function passkeysAvailable(): Promise<boolean> {
  if (typeof window === "undefined" || !window.PublicKeyCredential || isNumbered(window.location?.hostname ?? "")) return false;
  try {
    const check = window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable;
    if (typeof check !== "function") return false;
    return (await check.call(window.PublicKeyCredential)) === true;
  } catch {
    return false;
  }
}
