// The sign-in screen and passkey setup sheet in every state, with made-up data near the 20th of December 2026.
import { dayMonth, shortDay } from "../dates.ts";

interface GalleryReply {
  status: number;
  body: unknown;
}

type Reply = GalleryReply | { fail: true } | { wait: true };

interface GalleryState {
  surface: string;
  state: string;
  note?: string;
  lead?: boolean;
  replies: Record<string, Reply>;
}

export interface SignInSetup {
  component: "sign-in" | "passkey";
  online: boolean;
  code: string;
  submits: boolean;
  name: string;
  userAgent: string;
  available: boolean;
  prompt: "ok" | "cancel";
  done: boolean;
  /** Hold the browser support check open so the checking state can be seen. */
  checking?: boolean;
}

const SURFACE = "Sign-in and passkey setup";
const LOADED_AT = new Date("2026-12-20T09:15:00.000Z");
const YESTERDAY = new Date("2026-12-19T09:15:00.000Z");
const TOMORROW = new Date("2026-12-21T09:15:00.000Z");

// A browser description for each phone or desk, never a machine name.
export const agents = {
  faceId: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  desk: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

// Sign-in codes are five letters or digits in four groups, made up for the gallery.
function code(parts: [string, string, string, string]): string {
  return parts
    .map((part) => part.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5).padEnd(5, "X"))
    .join("-");
}

const CODE_READY = code([`OAK${String(LOADED_AT.getUTCDate()).padStart(2, "0")}`, "TIMBER", "JOINER", "B7K9"]);
const CODE_SIGNING_IN = code(["HOME7", "WEEK9", "SUNDAY", "ROAST"]);
const CODE_EXPIRED = code([`OLD${String(YESTERDAY.getUTCDate()).padStart(2, "0")}`, "FAMILY", "WEEK", "M4T2"]);
const CODE_REFUSED = code(["BRICK", "MORTAR", "QUOTE", "D6P8"]);
const CODE_UNREACHABLE = code(["QUAY", "HARBOR", "FERRY", "N8T4"]);
const CODE_TOO_MANY = code(["PLANK", "LEVEL", "SITE", "H3N5"]);
const CODE_OFFLINE = code(["ROOF", "SLATE", "LADDER", "K9W3"]);

// Made-up base64url values for the passkey prompts; the browser turns them into bytes.
const CHALLENGE = "AQIDBAUGBwgJCgsMDQ4PEA";
const USER_ID = "QnVpbGRlci1vd25lcg";
const RP_ID = "agnti.example";

function options(userName: string): Reply {
  return {
    status: 200,
    body: { challenge: CHALLENGE, rpId: RP_ID, userId: USER_ID, userName },
  };
}

function saved(credentialId: string): Reply {
  return { status: 200, body: { credentialId } };
}

function refused(status: number, error: string): Reply {
  return { status, body: { error } };
}

const SITE_ERROR = `Face ID could not be saved. Try again after ${dayMonth(TOMORROW)}.`;

export const setups: Record<string, SignInSetup> = {
  "No code yet": {
    component: "sign-in",
    online: true,
    code: "",
    submits: false,
    name: "This phone",
    userAgent: agents.faceId,
    available: true,
    prompt: "ok",
    done: false,
  },
  "Face ID signs in": {
    component: "sign-in",
    online: true,
    code: "",
    submits: false,
    name: "This phone",
    userAgent: agents.faceId,
    available: true,
    prompt: "ok",
    done: false,
  },
  Ready: {
    component: "sign-in",
    online: true,
    code: CODE_READY,
    submits: false,
    name: "This phone",
    userAgent: agents.faceId,
    available: true,
    prompt: "ok",
    done: false,
  },
  "Signing in": {
    component: "sign-in",
    online: true,
    code: CODE_SIGNING_IN,
    submits: true,
    name: "This phone",
    userAgent: agents.faceId,
    available: true,
    prompt: "ok",
    done: false,
  },
  "The code expired": {
    component: "sign-in",
    online: true,
    code: CODE_EXPIRED,
    submits: true,
    name: "This phone",
    userAgent: agents.faceId,
    available: true,
    prompt: "ok",
    done: false,
  },
  "The server refused": {
    component: "sign-in",
    online: true,
    code: CODE_REFUSED,
    submits: true,
    name: "This phone",
    userAgent: agents.faceId,
    available: true,
    prompt: "ok",
    done: false,
  },
  "Can't reach AGNTI": {
    component: "sign-in",
    online: true,
    code: CODE_UNREACHABLE,
    submits: true,
    name: "This phone",
    userAgent: agents.faceId,
    available: true,
    prompt: "ok",
    done: false,
  },
  "Too many tries": {
    component: "sign-in",
    online: true,
    code: CODE_TOO_MANY,
    submits: true,
    name: "This phone",
    userAgent: agents.faceId,
    available: true,
    prompt: "ok",
    done: false,
  },
  "Passkey setup offered": {
    component: "passkey",
    online: true,
    code: CODE_READY,
    submits: false,
    name: "Family tablet",
    userAgent: agents.faceId,
    available: true,
    prompt: "ok",
    done: false,
  },
  "A name that is too long": {
    component: "passkey",
    online: true,
    code: CODE_READY,
    submits: false,
    name: "The very long name for the phone on the kitchen table",
    userAgent: agents.faceId,
    available: true,
    prompt: "ok",
    done: false,
  },
  "Checking this browser": {
    component: "passkey",
    online: true,
    code: CODE_READY,
    submits: false,
    name: "This phone",
    userAgent: agents.faceId,
    available: true,
    prompt: "ok",
    done: false,
    checking: true,
  },
  "Waiting for Face ID": {
    component: "passkey",
    online: true,
    code: CODE_READY,
    submits: true,
    name: "Site phone",
    userAgent: agents.faceId,
    available: true,
    prompt: "ok",
    done: false,
  },
  "Cancelled by the person": {
    component: "passkey",
    online: true,
    code: CODE_READY,
    submits: true,
    name: "Site phone",
    userAgent: agents.faceId,
    available: true,
    prompt: "cancel",
    done: false,
  },
  "This device has no passkey support": {
    component: "passkey",
    online: true,
    code: CODE_READY,
    submits: false,
    name: "This phone",
    userAgent: agents.desk,
    available: false,
    prompt: "ok",
    done: false,
  },
  "Couldn't set up Face ID": {
    component: "passkey",
    online: true,
    code: CODE_READY,
    submits: true,
    name: "Site phone",
    userAgent: agents.faceId,
    available: true,
    prompt: "ok",
    done: false,
  },
  "Passkey setup done": {
    component: "passkey",
    online: true,
    code: CODE_READY,
    submits: true,
    name: "Site phone",
    userAgent: agents.faceId,
    available: true,
    prompt: "ok",
    done: true,
  },
  Offline: {
    component: "sign-in",
    online: false,
    code: CODE_OFFLINE,
    submits: false,
    name: "Site phone",
    userAgent: agents.faceId,
    available: true,
    prompt: "ok",
    done: false,
  },
};

export const states: GalleryState[] = [
  {
    surface: SURFACE,
    state: "No code yet",
    note: "The sign-in screen before a code is typed, with the button off and its reason shown.",
    replies: {},
  },
  {
    surface: SURFACE,
    state: "Ready",
    note: "A made-up code from the joinery firm's folder, typed in and ready to try.",
    replies: {
      "POST /api/session": { status: 200, body: { signedIn: true } },
    },
  },
  {
    surface: SURFACE,
    state: "Face ID signs in",
    note: "Face ID is set up, so it comes first and the code is one press away.",
    replies: { "GET /api/session": { status: 200, body: { signedIn: false, passkey: true } } },
  },
  {
    surface: SURFACE,
    state: "Signing in",
    note: "The code for the family's week is still on its way to the Record machine.",
    replies: {
      "POST /api/session": { wait: true },
    },
  },
  {
    surface: SURFACE,
    state: "The code expired",
    note: `The old code from ${shortDay(YESTERDAY, LOADED_AT)} no longer works, so the field is cleared.`,
    replies: {
      "POST /api/session": refused(401, "that code is not right"),
    },
  },
  {
    surface: SURFACE,
    state: "The server refused",
    note: "The Record machine turned down the sign-in from this browser.",
    replies: {
      "POST /api/session": refused(403, "This browser cannot sign in right now."),
    },
  },
  {
    surface: SURFACE,
    state: "Can't reach AGNTI",
    note: "The browser is online but the Record machine cannot be reached, so the screen says to check the private network.",
    replies: {
      "POST /api/session": { fail: true },
    },
  },
  {
    surface: SURFACE,
    state: "Too many tries",
    note: "Five tries have gone past, so the sign-in asks for a minute's wait.",
    replies: {
      "POST /api/session": refused(429, "too many tries; wait a minute"),
    },
  },
  {
    surface: SURFACE,
    state: "Passkey setup offered",
    lead: true,
    note: "Face ID is available on the tablet used for the family's week, with a name ready to save.",
    replies: {
      "POST /api/passkeys/options": options("family-week"),
      "POST /api/passkeys": saved("BwgJ-EjsO-thur-sday"),
    },
  },
  {
    surface: SURFACE,
    state: "A name that is too long",
    note: "A name longer than 40 characters wraps in the field, and the set-up button is off with its reason shown.",
    replies: {},
  },
  {
    surface: SURFACE,
    state: "Checking this browser",
    note: "The passkey sheet while the browser checks whether it can set up Face ID.",
    replies: {},
  },
  {
    surface: SURFACE,
    state: "Waiting for Face ID",
    note: "The site phone is showing the Face ID prompt while the passkey is being saved.",
    replies: {
      "POST /api/passkeys/options": options("site-owner"),
      "POST /api/passkeys": { wait: true },
    },
  },
  {
    surface: SURFACE,
    state: "Cancelled by the person",
    note: "The Face ID prompt was dismissed, so no passkey was saved and no error is shown.",
    replies: {
      "POST /api/passkeys/options": options("site-owner"),
    },
  },
  {
    surface: SURFACE,
    state: "This device has no passkey support",
    note: "An older desk browser cannot use a passkey, so approvals there go through without one.",
    replies: {
      "POST /api/session": { status: 200, body: { signedIn: true } },
    },
  },
  {
    surface: SURFACE,
    state: "Couldn't set up Face ID",
    note: `The Record machine could not save the passkey, so it asks to try again after ${dayMonth(TOMORROW)}.`,
    replies: {
      "POST /api/passkeys/options": options("site-owner"),
      "POST /api/passkeys": refused(409, SITE_ERROR),
    },
  },
  {
    surface: SURFACE,
    state: "Passkey setup done",
    note: "Face ID is now set up on the site phone for the building firm's approvals.",
    replies: {
      "POST /api/passkeys/options": options("site-owner"),
      "POST /api/passkeys": saved("Oak2-Join-ery4-Fri"),
    },
  },
  {
    surface: SURFACE,
    state: "Offline",
    note: "The Record machine cannot be reached, so sign-in and passkey setup both stop.",
    replies: {
      "POST /api/session": { fail: true },
      "POST /api/passkeys/options": { fail: true },
      "POST /api/passkeys": { fail: true },
    },
  },
];
