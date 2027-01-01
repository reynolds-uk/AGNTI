// The Bring in notes sheet in every state, with made-up files and the server's replies about them.
import type { BringInFile } from "../../../../packages/shared/src/bring-in.ts";

interface GalleryReply {
  status: number;
  body: unknown;
}

type Reply = GalleryReply | { fail: true } | { wait: true };

export interface GalleryState {
  surface: string;
  state: string;
  note?: string;
  lead?: boolean;
  /** The files chosen as the sheet opens, by name and size. */
  files?: readonly { name: string; size: number }[];
  /** The project the sheet was opened from. */
  projectId?: number;
  confidential?: boolean;
  /** Presses the button at the foot once there is something to bring in. */
  press?: boolean;
  replies: Record<string, Reply>;
}

const PROJECTS: Reply = {
  status: 200,
  body: {
    projects: [
      { id: 1, name: "Allotment", life: "personal" },
      { id: 2, name: "Kitchen refit", life: "personal" },
      { id: 3, name: "Spring programme", life: "work" },
    ],
  },
};
const NO_PROJECTS: Reply = { status: 200, body: { projects: [] } };

const file = (name: string, notes: number, more: Partial<BringInFile> = {}): BringInFile =>
  ({ name, notes, leftOut: 0, tooLong: 0, already: 0, why: null, ...more });

const checked = (files: BringInFile[]): Reply =>
  ({ status: 200, body: { files, notes: files.reduce((sum, one) => sum + one.notes, 0) } });

const named = (...names: string[]) => names.map((name) => ({ name, size: 900 }));

const THREE = [file("Kitchen refit.md", 12, { leftOut: 3 }), file("Seeds to order.md", 7), file("Builder.txt", 4, { leftOut: 1 })];
const THREE_FILES = named("Kitchen refit.md", "Seeds to order.md", "Builder.txt");
const saved = (notes: number, projectName: string): Reply =>
  ({ status: 201, body: { files: THREE, notes, projectId: 4, projectName, firstId: 401 } });

const SURFACE = "Bring in notes";

/** What the server says of notes that are to be sorted, and who could do it. */
const looked = (notes: object[], sorters: object[] = []): Reply => ({ status: 200, body: { notes, leftOut: [], sorters } });
const LOCAL = { id: "local", name: "Local AI", outside: false }, COMPANY = { id: "tool:one", name: "Another AI", outside: true };
const line = (text: string, n: number, more: object = {}) => ({ file: 0, line: n, text, heading: null, at: null, like: null, ...more });
const MIXED = [
  line("The Allotment shed needs a new roof before the winter", 1), line("Order onion sets for the Allotment", 2),
  line("The Spring programme goes to the printer on the 12th of February", 3, { like: { projectId: 3, text: "The programme goes to the printer on the 12th of February" } }),
  line("The Spring programme has nine talks in it", 4), line("Call Martin back", 5), line("Ask whether the hall is free in May", 6),
];

const plain: GalleryState[] = [
  {
    surface: SURFACE,
    state: "Nothing chosen",
    note: "What becomes a note, and that nothing is kept yet. On a desk there is also a place to drop files.",
    replies: { "GET /api/projects": PROJECTS },
  },
  {
    surface: SURFACE,
    state: "Reading",
    note: "The chosen files are being read.",
    files: THREE_FILES,
    replies: { "GET /api/projects": PROJECTS, "POST /api/bring-in/check": { wait: true } },
  },
  {
    surface: SURFACE,
    state: "Ready",
    lead: true,
    note: "How many notes come in from each file, what stays behind and why, then where they go.",
    files: THREE_FILES,
    replies: { "GET /api/projects": PROJECTS, "POST /api/bring-in/check": checked(THREE) },
  },
  {
    surface: SURFACE,
    state: "First project",
    note: "One file and no projects yet: the file's own name is offered for the project.",
    files: named("Reading list.md"),
    replies: { "GET /api/projects": NO_PROJECTS, "POST /api/bring-in/check": checked([file("Reading list.md", 1)]) },
  },
  {
    surface: SURFACE,
    state: "Into a project",
    note: "Opened from a project's own page, which is chosen already.",
    files: THREE_FILES,
    projectId: 1,
    replies: { "GET /api/projects": PROJECTS, "POST /api/bring-in/check": checked(THREE) },
  },
  {
    surface: SURFACE,
    state: "Some left out",
    note: "Seven files, of which some stay out whole; each says why, and the rest of the list is one press away.",
    files: [
      { name: "Holiday photo.jpg", size: 900 },
      { name: "Ten years of diaries.md", size: 3 * 1024 * 1024 },
      ...named("Kitchen refit.md", "Seeds to order.md", "Pasted page.md", "Builder.txt",
        "Notes from the meeting about the shared garden wall and who pays for which side of it.md"),
    ],
    replies: {
      "GET /api/projects": PROJECTS,
      "POST /api/bring-in/check": checked([
        file("Kitchen refit.md", 12, { leftOut: 3, already: 2 }),
        file("Seeds to order.md", 0, { why: "same" }),
        file("Pasted page.md", 0, { why: "tangled" }),
        file("Builder.txt", 4, { tooLong: 1 }),
        file("Notes from the meeting about the shared garden wall and who pays for which side of it.md", 1240, { leftOut: 86 }),
      ]),
    },
  },
  {
    surface: SURFACE,
    state: "Nothing in them",
    note: "The file holds only a heading and a table, so the sheet says that those do not become notes.",
    files: named("Budget table.md"),
    replies: { "GET /api/projects": PROJECTS, "POST /api/bring-in/check": checked([file("Budget table.md", 0, { leftOut: 42 })]) },
  },
  {
    surface: SURFACE,
    state: "Here already",
    note: "Every note in the files is in the record already.",
    files: THREE_FILES,
    replies: {
      "GET /api/projects": PROJECTS,
      "POST /api/bring-in/check": checked(THREE.map((one) => file(one.name, 0, { why: "same" }))),
    },
  },
  {
    surface: SURFACE,
    state: "Days that have moved",
    note: "A file that came in before, with other days in it and two tasks that are late. The owner says what is meant.",
    files: named("Spring programme.md"),
    projectId: 3,
    replies: {
      "GET /api/projects": PROJECTS,
      "POST /api/bring-in/check": checked([file("Spring programme.md", 6, { already: 14, elsewhere: 2, promises: 2, overdue: 2, moved: { count: 2, first: [
        { text: "Review the prices with Ines by the 7th of January", from: "2027-01-05", to: "2027-01-07" },
        { text: "Send the programme to the printer by the 12th of February", from: null, to: "2027-02-12" },
      ] } })]),
    },
  },
  {
    surface: SURFACE,
    state: "Too much",
    note: "More files than come in at a time, said before any of them is read.",
    files: Array.from({ length: 340 }, (_, index) => ({ name: `Note ${index + 1}.md`, size: 900 })),
    replies: { "GET /api/projects": PROJECTS },
  },
  {
    surface: SURFACE,
    state: "Saving",
    note: "The notes are on their way to the record.",
    files: THREE_FILES,
    press: true,
    replies: { "GET /api/projects": PROJECTS, "POST /api/bring-in/check": checked(THREE), "POST /api/bring-in": { wait: true } },
  },
  {
    surface: SURFACE,
    state: "Saved",
    note: "How many notes came in and where they are, with one button to see them.",
    files: THREE_FILES,
    press: true,
    replies: { "GET /api/projects": PROJECTS, "POST /api/bring-in/check": checked(THREE), "POST /api/bring-in": saved(23, "My notes") },
  },
  {
    surface: SURFACE,
    state: "Saved as confidential",
    note: "Confidential notes do not show in a project's list, so the button opens the first one instead.",
    files: THREE_FILES,
    press: true,
    confidential: true,
    replies: { "GET /api/projects": PROJECTS, "POST /api/bring-in/check": checked(THREE), "POST /api/bring-in": saved(23, "Allotment") },
  },
  {
    surface: SURFACE,
    state: "Refused",
    note: "The server did not keep them: the reason is shown and what was chosen stays.",
    files: THREE_FILES,
    press: true,
    replies: {
      "GET /api/projects": PROJECTS,
      "POST /api/bring-in/check": checked(THREE),
      "POST /api/bring-in": { status: 500, body: { error: "The notes could not be saved, so nothing was added." } },
    },
  },
  {
    surface: SURFACE,
    state: "Not read",
    note: "The server could not read the files. They can be tried again without choosing them again.",
    files: THREE_FILES,
    replies: {
      "GET /api/projects": PROJECTS,
      "POST /api/bring-in/check": { status: 500, body: { error: "The Record machine did not answer. Try again." } },
    },
  },
  {
    surface: SURFACE,
    state: "Offline",
    note: "Nothing can be brought in without the server, and the button says so.",
    replies: { "GET /api/projects": { fail: true } },
  },
  {
    surface: SURFACE,
    state: "Being sorted",
    note: "The AI on this computer says which project each note is about. It can be stopped, and what it did stays.",
    files: named("Everything.md"),
    replies: { "GET /api/projects": PROJECTS, "POST /api/bring-in/look": looked(Array.from({ length: 64 }, (_, i) => line(`Thing ${i}`, i + 1)), [LOCAL]), "POST /api/bring-in/place": { wait: true } },
  },
  {
    surface: SURFACE,
    state: "Sorted",
    note: "Which project each note goes to, with what nobody could place first. A project opens to show its notes and to move them.",
    files: named("Everything.md"),
    replies: { "GET /api/projects": PROJECTS, "POST /api/bring-in/look": looked(MIXED, [COMPANY]), "POST /api/bring-in/check": checked([file("Everything.md", 2)]) },
  },
  {
    surface: SURFACE,
    state: "Could be sorted",
    note: "With no AI on this computer, a company's AI that may read notes sorts them when it is asked to.",
    files: named("Everything.md"),
    replies: { "GET /api/projects": PROJECTS, "POST /api/bring-in/look": looked(Array.from({ length: 9 }, (_, i) => line(`Thing ${i}`, i + 1)), [COMPANY]), "POST /api/bring-in/check": checked([file("Everything.md", 9)]) },
  },
];

/** Notes with nothing to sort, for the states that are about something else. */
export const states: GalleryState[] = plain.map((state) => ({ ...state, replies: { "POST /api/bring-in/look": looked([]), ...state.replies } }));
