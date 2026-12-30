// T22-02: turning a question asked in plain words into the words worth searching for.
// Plain software only: no model, no package, no network.

import { wordsIn } from "../record/record.ts";

const STOP_WORDS = new Set<string>([
  "a", "about", "after", "again", "all", "also", "am", "an", "and", "any", "are", "as", "at",
  "be", "because", "been", "before", "being", "between", "both", "but", "by",
  "can", "cannot", "could", "did", "do", "does", "doing", "done", "don", "doesn", "didn",
  "each", "ever", "everything", "few", "for", "from", "further",
  "had", "happen", "happened", "happening", "happens", "has", "have", "having", "he", "her", "here", "hers", "him", "his", "how",
  "i", "if", "in", "into", "is", "isn", "it", "its", "just",
  "know", "knowing", "knew", "let", "like", "ll", "long",
  "many", "me", "more", "most", "much", "my",
  "no", "nor", "not", "now", "of", "off", "on", "once", "one", "only", "or", "other", "our", "ours", "out", "over", "own",
  "please", "re", "recall", "remember", "said", "same", "say", "saying", "she", "should", "so", "some", "something", "such",
  "tell", "telling", "than", "that", "the", "their", "theirs", "them", "then", "there", "these", "they", "thing", "things", "this", "those", "through", "to", "told", "too",
  "under", "until", "up", "us", "ve", "very", "want",
  "was", "wasn", "we", "were", "weren", "what", "when", "where", "which", "while", "who", "whom", "whose", "why", "will", "with", "won", "would", "wouldn",
  "you", "your", "yours",
]);

// Question-framing words that say what kind of answer is wanted, not what it is about.
// They still help rank a note, but a note that matches only one of these is not
// treated as a match for a question that names a subject.
const FRAMING_WORDS = new Set<string>([
  "agree", "agreed", "agreeing", "agreement", "agreements", "agrees",
  "choose", "chooses", "choosing", "chose", "chosen", "choice", "choices",
  "decide", "decided", "decides", "deciding", "decision", "decisions",
]);

const MAX_QUESTION_WORDS = 16;
const MAX_WORD_FORMS = 16;
// Tokens longer than this are not natural words; making forms for them would
// build a search query too large for the record's exact-match lookup.
const MAX_INFLECTED_WORD = 64;

/** Whether a question word frames the question rather than naming its subject. */
export function isFramingWord(word: string): boolean {
  return FRAMING_WORDS.has(word);
}

/** Splits text into lowercase words of letters and numbers, dropping punctuation. */
export function tokenize(text: string): string[] {
  return wordsIn(text);
}

/** The content words of a natural question, in order, without repeats or filler. */
export function questionWords(question: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const word of tokenize(question)) {
    if (word.length < 2 || STOP_WORDS.has(word) || seen.has(word)) continue;
    seen.add(word);
    out.push(word);
    if (out.length >= MAX_QUESTION_WORDS) break;
  }
  return out;
}

const isWord = (s: string) => s.length >= 2 && /^[\p{L}\p{N}]+$/u.test(s);

/** The past of what is asked about most in a business, where it is no ending: "who has to pay" finds "is not paid yet". */
const PASTS = [["pay", "paid"], ["buy", "bought"], ["sell", "sold"], ["send", "sent"], ["spend", "spent"], ["build", "built"]];

function singularOf(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith("sses") && word.length > 5) return word.slice(0, -2);
  if (word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

function collectInflections(word: string, addBase: (word: string) => void): void {
  if (word.length > 4 && word.endsWith("ied")) addBase(`${word.slice(0, -3)}y`);
  if (word.length > 4 && word.endsWith("ies")) addBase(`${word.slice(0, -3)}y`);
  if (word.length > 4 && word.endsWith("ing")) {
    const root = word.slice(0, -3);
    addBase(root);
    addBase(`${root}e`);
    if (root.length > 2 && root.at(-1) === root.at(-2)) addBase(root.slice(0, -1));
  }
  if (word.length > 3 && word.endsWith("ed")) {
    const root = word.slice(0, -2);
    addBase(root);
    addBase(`${root}e`);
    if (root.length > 2 && root.at(-1) === root.at(-2)) addBase(root.slice(0, -1));
  }
  if (word.length > 4 && word.endsWith("ly")) {
    const root = word.slice(0, -2);
    addBase(root);
    addBase(`${root}e`);
  }
}

function collectDerivedRoots(word: string, addBase: (word: string) => void): void {
  if (word.endsWith("ation") && word.length >= 8) {
    const root = word.slice(0, -5);
    addBase(root);
    addBase(`${root}ate`);
    addBase(`${root}e`);
    return;
  }
  if (word.endsWith("ition") && word.length >= 7) {
    const root = word.slice(0, -5);
    addBase(root);
    addBase(`${root}e`);
    return;
  }
  if (word.endsWith("sion") && word.length >= 7) {
    const root = word.slice(0, -4);
    addBase(root);
    addBase(`${root}d`);
    addBase(`${root}de`);
    return;
  }
  if (word.endsWith("tion") && word.length >= 6) {
    const root = word.slice(0, -4);
    addBase(root);
    addBase(`${root}t`);
    addBase(`${root}e`);
    return;
  }
  if (word.endsWith("ment") && word.length >= 7) {
    const root = word.slice(0, -4);
    addBase(root);
    addBase(`${root}e`);
    return;
  }
  if (word.endsWith("ance") && word.length >= 7) {
    const root = word.slice(0, -4);
    addBase(root);
    addBase(`${root}e`);
    return;
  }
  if (word.endsWith("ence") && word.length >= 7) {
    const root = word.slice(0, -4);
    addBase(root);
    addBase(`${root}e`);
    return;
  }
  if (word.endsWith("able") && word.length >= 7) {
    const root = word.slice(0, -4);
    addBase(root);
    addBase(`${root}e`);
    if (root.endsWith("i")) addBase(`${root.slice(0, -1)}y`);
    return;
  }
  if (word.endsWith("ible") && word.length >= 7) {
    const root = word.slice(0, -4);
    addBase(root);
    addBase(`${root}e`);
    return;
  }
  if (word.endsWith("ness") && word.length >= 7) {
    const root = word.slice(0, -4);
    addBase(root);
    if (root.endsWith("i")) addBase(`${root.slice(0, -1)}y`);
    return;
  }
  if (word.endsWith("ity") && word.length >= 6) {
    const root = word.slice(0, -3);
    addBase(root);
    addBase(`${root}e`);
    return;
  }
  if (word.endsWith("al") && word.length >= 5) {
    const root = word.slice(0, -2);
    addBase(root);
    addBase(`${root}e`);
  }
}

function addVerbNouns(base: string, add: (word: string) => void): void {
  if (base.endsWith("de") && base.length >= 6) add(`${base.slice(0, -2)}sion`);
  if (base.endsWith("te") && base.length >= 6) add(`${base.slice(0, -2)}tion`);
  if (base.endsWith("ce") && base.length >= 5) add(`${base.slice(0, -1)}tion`);
  if (base.endsWith("t") && base.length >= 3) add(`${base}ion`);
  if (base.endsWith("ss") && base.length >= 5) add(`${base}ion`);
  if (base.endsWith("y") && base.length >= 3) {
    add(`${base.slice(0, -1)}ied`);
    add(`${base.slice(0, -1)}ies`);
  }
}

function addGenericForms(base: string, add: (word: string) => void): void {
  if (base.length < 3 || base.endsWith("ed") || base.endsWith("ing")) return;
  if (base.endsWith("e")) {
    const stem = base.slice(0, -1);
    add(`${stem}ment`);
    add(`${base}ment`);
    add(`${stem}al`);
    add(`${stem}ance`);
    add(`${stem}ence`);
    add(`${stem}able`);
  } else {
    add(`${base}ment`);
    add(`${base}al`);
    add(`${base}ance`);
    add(`${base}ence`);
    add(`${base}able`);
  }
}

/**
 * The word itself plus close word forms a note may use instead:
 * "decided" finds "decision", "agreement" finds "agreed", and so on.
 * The first form is always the word itself.
 */
export function wordForms(input: string): string[] {
  const tokens = tokenize(input);
  const word = tokens[0] ?? "";
  if (!word) return [];
  const forms = new Set<string>();
  const add = (candidate: string) => {
    if (isWord(candidate)) forms.add(candidate);
  };
  const bases = new Set<string>();
  const addBase = (candidate: string) => {
    if (!isWord(candidate)) return;
    bases.add(candidate);
    add(candidate);
  };

  add(word);
  if (word.length > MAX_INFLECTED_WORD) return [...forms];
  const singular = singularOf(word);
  add(singular);
  addBase(singular);
  for (const pair of PASTS) if (pair.includes(word)) pair.forEach(add);
  for (const candidate of new Set([word, singular])) {
    collectInflections(candidate, addBase);
    collectDerivedRoots(candidate, addBase);
  }

  // Useful verb-to-noun and noun-to-verb forms come before broader guesses.
  const list = [...bases];
  for (const base of list) addVerbNouns(base, add);
  for (const base of list) addGenericForms(base, add);
  return [...forms].slice(0, MAX_WORD_FORMS);
}
