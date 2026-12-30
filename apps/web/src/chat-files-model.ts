// What goes with a question in Chat: the rules, and the words on the screen. No React here, so it can be tested on its own.
import type { ChatStatus } from "./chat-status.ts";

export const MAX_FILES = 6;
const MAX_NAME = 200;
/** The words of a question and its files together, until AGNTI has said what the chosen AI takes. */
const WORDS = 8_000;

/** A file as it is sent: its words, or a picture made small enough, as base64. */
export type ChatFile = { name: string; words: string } | { name: string; picture: string; type: string };
/** A file as the conversation shows it. */
export interface SaidFile { n: number; name: string; picture: boolean }
/** One in the box, from the moment it is chosen. */
export interface AddedFile { id: number; name: string; file: ChatFile | null }

export const ADD_FILES_LABEL = "Add pictures or files";
export const DROP_LINE = "Drop to add to your question";
export const FILES_GONE = "The files of this question are no longer on this device. Put it back in the box and add them again.";
export const PUT_BACK_LABEL = "Put back in the box";
/** Said when words go back in the box and some of their files cannot. */
export const addAgainLine = (names: readonly string[]): string => `Add ${names.join(", ")} again: ${names.length === 1 ? "it is" : "they are"} not in the box.`;
/** Said before the files of a question go to an AI they were not first sent to. */
export const otherAiLine = (name: string | null): string => `${name ?? "The local AI"} answers in Chat now. Try again to send this question and its files to ${name ?? "the local AI"}.`;
export const isPicture = (f: ChatFile): f is Extract<ChatFile, { picture: string }> => "picture" in f;
export const pictureSrc = (f: ChatFile): string | null => (isPicture(f) ? `data:${f.type};base64,${f.picture}` : null);
export const fileAddress = (chatId: string, turnId: number, n: number): string => `/api/chats/${encodeURIComponent(chatId)}/files/${turnId}/${n}`;

/** A name as AGNTI keeps it: one line, and not endless. */
export function fileName(name: string): string {
  return [...name.replace(/[\s\p{Cc}\u2028\u2029]+/gu, " ").trim()].slice(0, MAX_NAME).join("") || "File";
}

/** What a file is taken for, from its name and what the device says it is. Anything not known is tried as words. */
export function fileSort(name: string, type: string): "picture" | "word" | "pdf" | "text" {
  const end = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  if (end === "svg" || type === "image/svg+xml") return "text";
  if (type.startsWith("image/") || /^(jpe?g|png|webp|gif|heic|heif|avif|bmp|tiff?)$/.test(end)) return "picture";
  if (end === "docx" || type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "word";
  if (end === "pdf" || type === "application/pdf") return "pdf";
  return "text";
}

export type FileFault = "picture" | "huge" | "pdf" | "kind" | "blank" | "big";
/** Why a file was not added, and what to do about it. */
export function fileFaultLine(name: string, why: FileFault): string {
  switch (why) {
    case "picture": return `This device can't open ${name} as a picture. Save it as a JPEG and add that.`;
    case "huge": return `${name} is too large a picture to add. Save a smaller copy, or take a screenshot of it, and add that.`;
    case "pdf": return `${name} is a PDF, and Chat can't read those yet. Copy its words into the box, or add a picture of the page.`;
    case "kind": return `Chat can't read ${name}. It takes pictures, Word documents (.docx) and files of plain words.`;
    case "blank": return `There are no words in ${name}.`;
    case "big": return `${name} is too long to add. Add the part you are asking about.`;
  }
}
export const TOO_MANY_LINE = `A question takes up to ${MAX_FILES} files. The rest were left out.`;

const grouped = (n: number): string => n.toLocaleString("en-GB");
export const wordsIn = (added: readonly AddedFile[]): number => added.reduce((n, a) => n + (a.file !== null && !isPicture(a.file) ? a.file.words.length : 0), 0);

/** Why a question with these files cannot be asked yet, or null. */
export function filesWhy(text: string, added: readonly AddedFile[], status: ChatStatus | null): string | null {
  if (added.length === 0) return null;
  if (added.some((a) => a.file === null)) return "Wait until the files are read";
  // Nothing is said to go anywhere, and nothing goes, until it is known who answers.
  if (status === null || status.on !== true) return "Checking who answers";
  const on = status;
  if (on.pictures === false && added.some((a) => a.file !== null && isPicture(a.file))) {
    return `${on.ai?.name ?? "This AI"} can't be given pictures from here. Choose another AI, or take the picture away.`;
  }
  const words = wordsIn(added);
  const most = on.words ?? WORDS;
  const held = text.trim().length + words;
  if (words > 0 && held > most) {
    return `Your question and its files hold ${grouped(held)} characters. ${on.ai === undefined ? `The local AI takes ${grouped(most)}: choose another AI, or add less.` : `The most is ${grouped(most)}: add less.`}`;
  }
  return null;
}

/** Who will see the files. Said before they are sent, never after. */
export function filesGoLine(count: number, status: ChatStatus | null): string {
  if (status === null || status.on !== true) return "";
  const ai = status.ai;
  const what = count === 1 ? "This goes" : "These go";
  return ai === undefined ? `${what} to the local AI only.` : `${what} to ${ai.name} with your question.`;
}

export function readSaidFiles(v: unknown): SaidFile[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const files = v.filter((f): f is SaidFile => typeof f === "object" && f !== null && Number.isSafeInteger((f as SaidFile).n) && (f as SaidFile).n > 0
    && typeof (f as SaidFile).name === "string" && typeof (f as SaidFile).picture === "boolean").slice(0, MAX_FILES)
    .map((f) => ({ n: f.n, name: f.name, picture: f.picture }));
  return files.length === 0 ? undefined : files;
}

/** The files of a question told in one string, to know the same question when it comes back from AGNTI. */
export const filesMark = (files: readonly SaidFile[] | undefined): string => (files ?? []).map((f) => `${f.picture ? "p" : "w"}${f.name}`).join("\n");
