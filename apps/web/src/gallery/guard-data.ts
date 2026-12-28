// When something breaks: a screen that threw while drawing, and an address the app does not know.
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

export const states: GalleryState[] = [
  {
    surface: "When something breaks",
    state: "Screen breaks",
    lead: true,
    note: "A screen broke while drawing, so one calm panel stands in its place inside the frame, with Try again and Go to Today.",
    replies: {},
  },
  {
    surface: "When something breaks",
    state: "Unknown address",
    note: "An address the app does not know says so inside the frame, with Go to Today.",
    replies: {},
  },
];
