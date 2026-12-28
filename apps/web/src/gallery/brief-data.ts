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

const MADE_AT_EMPTY = "2026-12-24T08:00:00.000Z";
const MADE_AT_SHORT = "2026-12-24T08:00:00.000Z";
const MADE_AT_LONG = "2026-12-23T08:00:00.000Z";

export const states: GalleryState[] = [
  {
    surface: "Brief",
    state: "Loading",
    note: "The brief card while the brief is on its way.",
    replies: {
      "GET /api/brief": { wait: true },
    },
  },
  {
    surface: "Brief",
    state: "None yet",
    note: "Nothing in the brief so far.",
    replies: {
      "GET /api/brief": {
        status: 200,
        body: {
          headline: "Nothing needs you this morning.",
          sections: [],
          madeAt: MADE_AT_EMPTY,
        },
      },
    },
  },
  {
    surface: "Brief",
    state: "A short brief",
    note: "One line to look at.",
    replies: {
      "GET /api/brief": {
        status: 200,
        body: {
          headline: "One thing needs you today.",
          sections: [
            {
              title: "Today",
              lines: ["Review the draft plan for the garden shed."],
            },
          ],
          madeAt: MADE_AT_SHORT,
        },
      },
    },
  },
  {
    surface: "Brief",
    state: "A long brief",
    lead: true,
    note: "Many lines across two sections, written over 12 hours ago.",
    replies: {
      "GET /api/brief": {
        status: 200,
        body: {
          headline: "Ten things need you today.",
          sections: [
            {
              title: "Needs your yes",
              lines: [
                "Order the bathroom tiles for the family bathroom refit, £64.00",
                "Price the handmade glazed wall tiles and matching skirting for the family bathroom, £1250000.00",
                "Approve the sample budget for the print run, £42.00",
                "Send the updated schedule to the workshop.",
                "Check the paint colour sample before ordering.",
                "Answer the question about the delivery date.",
                "Pick a date for the next review.",
              ],
            },
            {
              title: "This week",
              lines: [
                "Compare two quotes for the shelving.",
                "Write the short guide for the new bench.",
                "Sort the receipts for the month.",
              ],
            },
          ],
          madeAt: MADE_AT_LONG,
        },
      },
    },
  },
  {
    surface: "Brief",
    state: "Error",
    note: "The brief did not load, with a way to try again.",
    replies: {
      "GET /api/brief": {
        status: 500,
        body: { error: "The brief could not be loaded." },
      },
    },
  },
  {
    surface: "Brief",
    state: "Offline",
    note: "The brief card with no connection.",
    replies: {
      "GET /api/brief": { fail: true },
    },
  },
];
