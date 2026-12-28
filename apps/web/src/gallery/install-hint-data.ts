// The home-screen hint in every state, with made-up browser details.
import type { InstallInput } from "../install-model.ts";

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

export interface InstallHintState extends GalleryState {
  note: string;
  input: InstallInput;
  open: boolean;
}

const SURFACE = "The home-screen hint";

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const DESK_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function input(over: Partial<InstallInput>): InstallInput {
  return {
    standalone: false,
    userAgent: DESK_UA,
    promptOffered: false,
    ...over,
  };
}

export const states: InstallHintState[] = [
  {
    surface: SURFACE,
    state: "On an iPhone in Safari",
    lead: true,
    note: "The quiet row an iPhone in Safari shows in Account, before its steps are opened.",
    replies: {},
    input: input({ userAgent: IPHONE_UA }),
    open: false,
  },
  {
    surface: SURFACE,
    state: "On an Android phone that can install",
    note: "The quiet row an Android phone in Chrome shows, before its steps are opened.",
    replies: {},
    input: input({ userAgent: ANDROID_UA }),
    open: false,
  },
  {
    surface: SURFACE,
    state: "On a desk browser that can install",
    note: "The quiet row a desk browser shows when it can install AGNTI in one tap.",
    replies: {},
    input: input({ userAgent: DESK_UA, promptOffered: true }),
    open: false,
  },
  {
    surface: SURFACE,
    state: "iPhone steps opened",
    note: "The sheet open on an iPhone in Safari, with its three steps and why.",
    replies: {},
    input: input({ userAgent: IPHONE_UA }),
    open: true,
  },
  {
    surface: SURFACE,
    state: "Android steps opened",
    note: "The sheet open on an Android phone in Chrome, with its three steps and why.",
    replies: {},
    input: input({ userAgent: ANDROID_UA }),
    open: true,
  },
  {
    surface: SURFACE,
    state: "Install button opened",
    note: "The sheet open on a desk browser, with the one-tap Install AGNTI button.",
    replies: {},
    input: input({ userAgent: DESK_UA, promptOffered: true }),
    open: true,
  },
  {
    surface: SURFACE,
    state: "Already on the home screen",
    note: "Nothing shows because AGNTI is already on the home screen.",
    replies: {},
    input: input({ userAgent: IPHONE_UA, standalone: true }),
    open: false,
  },
  {
    surface: SURFACE,
    state: "A desk browser that cannot install",
    note: "Nothing shows because this desk browser cannot offer an install.",
    replies: {},
    input: input({ userAgent: DESK_UA }),
    open: false,
  },
];
