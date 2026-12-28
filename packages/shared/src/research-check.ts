// Checks a research result's sources with plain software.
// Pure: no imports, so it can run anywhere.

export interface Finding { level: "fail" | "warn"; what: string }

interface Claim { text: string; sources: number[] }
interface Source { n: number; url: string; title: string; retrievedAt: string; quote: string }
interface Result { answer: string; claims: Claim[]; sources: Source[] }

const DAY_MS = 24 * 60 * 60 * 1000;

// Lower-case, collapse whitespace, and make straight/curly quotes and dashes the same.
function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u2035]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033\u2036]/g, '"')
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when a number runs on from a into b: "£9" is not what a page says when it says "£9,000". */
function cutsNumber(a: string, b: string): boolean {
  return /\d$/.test(a) ? /^[.,]?\d/.test(b) : /\d[.,]$/.test(a) && /^\d/.test(b);
}

/** Whether the quote is in the text, with no number at either end of it cut short. */
function holds(text: string, quote: string): boolean {
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) {
    const end = at + quote.length;
    if (!cutsNumber(text.slice(Math.max(0, at - 2), at), quote) && !cutsNumber(quote.slice(-2), text.slice(end, end + 2))) return true;
    if (quote === "") return true;
  }
  return false;
}

/** pages: the text fetched for each source url by the search door, keyed by url. */
export function checkSources(result: Result, pages: Record<string, string>): Finding[] {
  const findings: Finding[] = [];
  const byNumber = new Map<number, Source>();
  const numbers = new Set(result.sources.map((s) => s.n));

  // Rule 2: two sources share a number, or the same url.
  const seenUrls = new Set<string>();
  const seenNumbers = new Set<number>();
  for (const s of result.sources) {
    if (seenNumbers.has(s.n)) {
      findings.push({ level: "fail", what: `more than one source has number ${s.n}` });
    }
    seenNumbers.add(s.n);
    if (seenUrls.has(s.url)) {
      findings.push({ level: "fail", what: `more than one source has url ${s.url}` });
    }
    seenUrls.add(s.url);
    if (!byNumber.has(s.n)) byNumber.set(s.n, s);
  }

  // Rule 1 and rule 6, per claim.
  const cited = new Set<number>();
  for (const claim of result.claims) {
    if (claim.sources.length === 0) {
      findings.push({ level: "warn", what: `claim has no sources: ${claim.text}` });
    }
    for (const n of claim.sources) {
      cited.add(n);
      if (!numbers.has(n)) {
        findings.push({ level: "fail", what: `claim cites number ${n} with no source: ${claim.text}` });
      }
    }
  }

  const now = Date.now();
  const normalizedPages = new Map<string, string>();

  for (const s of result.sources) {
    // Rule 4: a source's url has no fetched page.
    const page = Object.prototype.hasOwnProperty.call(pages, s.url) ? pages[s.url] : undefined;
    if (page === undefined) {
      findings.push({ level: "fail", what: `source ${s.n} has no fetched page for ${s.url}` });
    } else {
      // Rule 3: the quote does not appear in the page's text.
      let text = normalizedPages.get(s.url);
      if (text === undefined) {
        text = plain(page);
        normalizedPages.set(s.url, text);
      }
      const quote = plain(s.quote);
      if (!holds(text, quote)) {
        findings.push({ level: "fail", what: `source ${s.n} quote does not appear in its page` });
      }
    }

    // Rule 5: a source no claim cites.
    if (!cited.has(s.n)) {
      findings.push({ level: "warn", what: `source ${s.n} is not cited by any claim` });
    }

    // Rule 7: retrievedAt is in the future by more than a day.
    const retrieved = Date.parse(s.retrievedAt);
    if (!Number.isNaN(retrieved) && retrieved > now + DAY_MS) {
      findings.push({ level: "warn", what: `source ${s.n} was retrieved in the future` });
    }
  }

  return findings;
}
