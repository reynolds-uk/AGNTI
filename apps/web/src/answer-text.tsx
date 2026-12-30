// Draws a written answer: its headings, lists, tables, quotes and code, and the source numbers in its lines.
import { Fragment, memo, useId } from "react";
import type { ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import type { AnswerSource } from "./answer.tsx";
import { answerShape, lineRuns } from "./answer-shape.ts";
import type { Block, Run } from "./answer-shape.ts";
import { citeRuns, groupParts } from "./cite-split.ts";
import type { Part } from "./cite-split.ts";
import { markParts } from "./mark-parts.ts";
import type { Marked } from "./mark-parts.ts";
import { addressShown } from "./link-words.ts";
import { useCopyButton } from "./copy.ts";
import { shortDay } from "./dates.ts";
import { openItem } from "./item-reader.tsx";
import { cx } from "./ui.tsx";

const KIND_WORD: Record<string, string> = {
  note: "Note",
  decision: "Decision",
  fact: "Fact",
  commitment: "Promise",
};

function SourceDetail({ source }: { source: AnswerSource }) {
  const kind = KIND_WORD[source.kind] ?? "Source";
  const date = shortDay(new Date(source.at));
  return (
    <span className="flex min-w-0 flex-col gap-1 break-words">
      <span className="text-sm font-medium text-text">{source.source.title}</span>
      <span className="text-sm text-text-secondary">{date === "" ? kind : <>{kind} · {date}</>}</span>
      {source.source.locator && <span className="text-sm text-text-secondary">{source.source.locator}</span>}
      {source.passage && (
        <span className="text-sm mt-2 border-l-2 border-border-strong pl-3 text-text-secondary">{source.passage}</span>
      )}
    </span>
  );
}

interface LineProps {
  sources: AnswerSource[];
  onCite?: (cite: number) => void;
  links: boolean;
  numbers: boolean;
  sites: boolean;
}

/** Words drawn one way. No italic face ships with the app, so softer words are a little heavier instead. */
function Words({ run, links, sites, inside = false }: { run: Run; links: boolean; sites: boolean; /** It stands in brackets already. */ inside?: boolean }) {
  const look = cx(run.strong ? "font-semibold" : run.em && "font-medium", run.struck && "line-through");
  if (run.code) return <code className={cx("rounded-inner bg-surface-selected px-1 font-mono text-sm break-words", look)}>{run.text}</code>;
  if (run.href !== undefined) {
    const place = addressShown(run.text, run.href, sites);
    if (!links) return <span className={look || undefined}>{run.text === run.href || place === "" ? run.href : `${run.text} (${run.href})`}</span>;
    return (
      <>
        <a href={run.href} target="_blank" rel="noopener noreferrer"
          className={cx("break-words rounded-inner text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary", look)}>
          {run.text}
        </a>
        {place !== "" && <span className="break-words text-text-tertiary">{inside ? ", " : " ("}<bdi>{place}</bdi>{inside ? "" : ")"}</span>}
      </>
    );
  }
  return look ? <span className={look}>{run.text}</span> : <>{run.text}</>;
}

function Line({ text, writing, sources, onCite, links, numbers, sites }: LineProps & { text: string; writing: boolean }) {
  const base = useId();
  const byNumber = new Map(sources.map((s) => [s.n, s]));
  const highest = sources.reduce((max, s) => (s.n > max ? s.n : max), 0);

  const show = (id: string) => {
    if (typeof document === "undefined") return;
    const el = document.getElementById(id);
    if (!(el instanceof HTMLElement)) return;
    try {
      if (!el.matches(":popover-open") && typeof el.showPopover === "function") el.showPopover();
    } catch {
      // A browser without the popover API simply keeps the mark as a plain number.
    }
  };

  // In Chat, what rests on a note of the owner's is marked. In a job's report the numbers are pages of the web.
  const draw = (part: Marked, key: string) => {
    const words = renderPart(part, key);
    return part.mark && words !== null ? <mark key={key} className="marked">{words}</mark> : words;
  };
  const renderPart = (part: Part, key: string) => {
    if ("text" in part) return <Words key={key} run={part} links={links} sites={sites} inside={bracketed.has(part)} />;
    const source = byNumber.get(part.cite);
    if (!source) return null;
    const kind = KIND_WORD[source.kind] ?? "Source";
    const date = shortDay(new Date(source.at));
    const id = `${base}-cite-${key}`;
    return (
      <Fragment key={key}>
        <button type="button"
          aria-label={`Source ${part.cite}: ${kind}, ${source.source.title}, ${date}`}
          {...(date === "" ? { "aria-label": `Source ${part.cite}: ${kind}, ${source.source.title}` } : {})}
          onClickCapture={(e) => { e.preventDefault(); e.stopPropagation(); onCite?.(part.cite); openItem(source.id); }}
          onFocus={() => show(id)} onClick={() => show(id)}
          className="relative -my-4 ml-1 inline-flex min-h-tap items-center justify-center align-super rounded-inner font-mono tabular text-xs font-bold leading-none text-link transition-colors duration-fast ease-out hover:text-text active:text-text-secondary focus-visible:-outline-offset-2 before:absolute before:-inset-x-5 before:inset-y-0 before:content-['']">
          {part.cite}
        </button>
        <div id={id} popover="auto" className="source-pop">
          <SourceDetail source={source} />
        </div>
      </Fragment>
    );
  };

  const runs = lineRuns(text, writing);
  // An answer from the web puts its links in brackets, and the name of the site needs none of its own there.
  const bracketed = new Set<Part>(runs.filter((run, i) => run.href !== undefined && /\($/.test(runs[i - 1]?.text ?? "") && /^\)/.test(runs[i + 1]?.text ?? "")));
  return (
    <>
      {groupParts(!numbers ? runs : links ? markParts(citeRuns(runs, highest)) : citeRuns(runs, highest)).map((run, i) => {
        if (!Array.isArray(run)) return draw(run, `${i}`);
        return (
          <span key={i} className="whitespace-nowrap">
            {run.map((part, j) => draw(part, `${i}-${j}`))}
          </span>
        );
      })}
    </>
  );
}

/** Code as it was written, with its language and a way to copy it. */
function CodeBlock({ text, language }: { text: string; language: string }) {
  const { state, label, announcement, copy } = useCopyButton("Copy code");
  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-card border border-border bg-surface">
      <div className="flex h-tap items-center justify-between border-b border-border pl-4">
        <span className="truncate font-mono text-xs text-text-secondary">{language}</span>
        <button type="button" aria-label={label} title={label} onClick={() => void copy(text)}
          className="answer-action size-11 shrink-0 focus-visible:-outline-offset-2">
          {state === "copied"
            ? <Check aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
            : <Copy aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />}
        </button>
        <span role="status" className="sr-only">{announcement}</span>
      </div>
      <pre tabIndex={0} aria-label={language === "" ? "Code" : `Code, ${language}`} className="overflow-x-auto px-4 py-3 focus-visible:-outline-offset-2">
        <code className="block whitespace-pre font-mono text-sm text-text">{text}</code>
      </pre>
    </div>
  );
}

const SIDE = { left: "text-left", right: "text-right tabular", center: "text-center" } as const;

function Blocks({ blocks, writing, ...line }: LineProps & { blocks: Block[]; writing: boolean }): ReactNode {
  return blocks.map((block, i) => {
    // Only the last words of an answer that is still coming can have a mark that is not closed yet.
    const open = writing && i === blocks.length - 1;
    switch (block.kind) {
      case "code":
        return <CodeBlock key={i} text={block.text} language={block.language} />;
      case "rule":
        return <hr key={i} className="my-1 border-0 border-t border-border" />;
      case "heading": {
        const Tag = block.level <= 2 ? "h3" : "h4";
        return (
          <Tag key={i} className={cx("break-words", i > 0 && "mt-2", block.level <= 2 ? "text-lg" : "text-md font-semibold")}>
            <Line text={block.text} writing={open} {...line} />
          </Tag>
        );
      }
      case "quote":
        return (
          <blockquote key={i} className="flex min-w-0 flex-col gap-3 pl-5 text-text-secondary">
            <Blocks blocks={block.blocks} writing={open} {...line} />
          </blockquote>
        );
      case "list": {
        const List = block.start === null ? "ul" : "ol";
        const loose = block.items.some((item) => item.length > 1 && item.some((b, j) => j > 0 && b.kind !== "list"));
        return (
          <List key={i} {...(block.start !== null && block.start !== 1 ? { start: block.start } : {})}
            className={cx("flex min-w-0 flex-col pl-6 marker:text-text-tertiary", loose ? "gap-3" : "gap-1", block.start === null ? "list-disc" : "list-decimal marker:tabular")}>
            {block.items.map((item, j) => (
              <li key={j} className="min-w-0 pl-1">
                <div className={cx("flex min-w-0 flex-col", loose ? "gap-3" : "gap-1")}>
                  <Blocks blocks={item} writing={open && j === block.items.length - 1} {...line} />
                </div>
              </li>
            ))}
          </List>
        );
      }
      case "table":
        return (
          <div key={i} role="region" aria-label="Table" tabIndex={0} className="min-w-0 max-w-full overflow-x-auto rounded-card border border-border bg-surface focus-visible:-outline-offset-2">
            <table className="w-full border-collapse text-md lg:text-sm">
              <thead>
                <tr>
                  {block.head.map((cell, j) => (
                    <th key={j} scope="col" className={cx("px-3 py-2 align-bottom lg:px-4 text-sm font-medium text-text-secondary", cell.length <= 24 && "whitespace-nowrap", SIDE[block.align[j] ?? "left"])}>
                      <Line text={cell} writing={false} {...line} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, r) => (
                  <tr key={r} className="border-t border-border">
                    {row.map((cell, j) => (
                      <td key={j} className={cx("whitespace-pre-wrap px-3 py-2 align-top lg:px-4", cell.length > 24 && "min-w-40", SIDE[block.align[j] ?? "left"])}>
                        <Line text={cell} writing={open && r === block.rows.length - 1 && j === row.length - 1} {...line} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      default:
        return (
          <p key={i} className="whitespace-pre-wrap break-words">
            <Line text={block.text} writing={open} {...line} />
          </p>
        );
    }
  });
}

/**
 * `numbers` is false for an answer that was shown no notes: a number in brackets there is only a number in brackets. `links` is
 * true only in Chat: an address in what a job read on the web is only words. A long conversation is drawn again for every few
 * words that arrive, so an answer that has not changed is not read again. `onCite` must stay the same function.
 */
export const AnswerText = memo(function AnswerText({ text, sources, onCite, writing = false, links = false, numbers = true, sites = false }: {
  text: string;
  sources: AnswerSource[];
  onCite?: (cite: number) => void;
  writing?: boolean;
  links?: boolean;
  numbers?: boolean;
  /** For an answer from the web: the name of the site stands beside a link, and not the whole address. */
  sites?: boolean;
}) {
  return (
    <div className={cx("flex min-w-0 max-w-reading flex-col", links ? "answer-words gap-4" : "gap-3 text-md")}>
      <Blocks blocks={answerShape(text)} writing={writing} sources={sources} onCite={onCite} links={links} numbers={numbers} sites={sites} />
    </div>
  );
}, (a, b) => a.text === b.text && a.writing === b.writing && a.links === b.links && a.numbers === b.numbers && a.sites === b.sites && a.onCite === b.onCite
  && a.sources.length === b.sources.length && a.sources.every((s, i) => s.id === b.sources[i]!.id && s.n === b.sources[i]!.n));
