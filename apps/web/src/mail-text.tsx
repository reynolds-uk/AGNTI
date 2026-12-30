// The words of a mail as they are drawn: plain text and nothing else. A link stands in its sentence as the whole address it leads
// to, and opens in another tab, as every address outside AGNTI does.
import { mailParts } from "./mail-model.ts";

export function MailText({ words }: { words: string }) {
  return (
    <p className="max-w-reading whitespace-pre-wrap break-words text-md text-text">
      {mailParts(words).map((part, i) => ("text" in part ? <span key={i}>{part.text}</span> : (
        <a key={i} href={part.link} target="_blank" rel="noopener noreferrer"
          className="break-all rounded-inner text-sm text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary"><bdi>{part.link}</bdi></a>
      )))}
    </p>
  );
}
