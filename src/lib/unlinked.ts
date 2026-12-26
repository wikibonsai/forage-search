/**
 * Unlinked mention matching utilities.
 *
 * Supports three toggleable modes:
 * - Word boundary: only match whole words
 * - Hyphen-aware: match "analytic-reading" as "analytic reading" too
 * - Stemming: match inflected forms (criticize → criticizes, criticizing, etc.)
 */

import * as twine from '@wikibonsai/twine-utils';

import { WORD_CHARS, wholeWordMatches } from './word';

/** how a filename mention matches: on word boundaries, with hyphens as spaces, and by word stem */
export interface UnlinkedMatchOpts {
  wordBoundary: boolean;
  hyphenAware: boolean;
  stemming: boolean;
}

/** A plain-text mention occurrence in RAW file content: position/length
 *  address the original text, so snippet windows slice directly. */
export interface MentionOccurrence {
  position: number;
  length: number;
}

/** a body's stemmed words, with the lookups built from them when a check first needs one */
interface BodyStems {
  list: string[];
  /** whole-word lookups: one check scans `list`, a second check against the body builds this set */
  words: Set<string> | null;
  /** `list` scanned once for a whole-word check */
  scanned: boolean;
  /** substring lookups: `list` joined by spaces */
  text: string | null;
}

/** what a mention check reads from a body text */
interface BodyReading {
  text: string;
  lower: string;
  /** built by the first stemming check against this body */
  stems: BodyStems | null;
}

/** simple English suffix stemmer: strips common inflectional endings */
export function simpleStem(word: string): string {
  return stemOnce(stemOnce(word.toLowerCase()));
}

function stemOnce(w: string): string {
  // order matters: longest suffixes first
  if (w.endsWith('izing')) return w.slice(0, -5) + 'ize';
  if (w.endsWith('ising')) return w.slice(0, -5) + 'ise';
  if (w.endsWith('ating')) return w.slice(0, -5) + 'ate';
  if (w.endsWith('tion')) return w.slice(0, -4) + 'te';
  if (w.endsWith('sion')) return w.slice(0, -4) + 'de';
  if (w.endsWith('ment')) return w.slice(0, -4);
  if (w.endsWith('ness')) return w.slice(0, -4);
  if (w.endsWith('able')) return w.slice(0, -4);
  if (w.endsWith('ible')) return w.slice(0, -4);
  if (w.endsWith('ically')) return w.slice(0, -6) + 'ic';
  if (w.endsWith('ical')) return w.slice(0, -4) + 'ic';
  if (w.endsWith('ally')) return w.slice(0, -4);
  if (w.endsWith('ying')) return w.slice(0, -4) + 'y';
  if (w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.endsWith('ing')) return w.slice(0, -3);
  if (w.endsWith('ize')) return w.slice(0, -3) + 'ize';
  if (w.endsWith('ise')) return w.slice(0, -3) + 'ise';
  if (w.endsWith('ous')) return w.slice(0, -3);
  if (w.endsWith('ful')) return w.slice(0, -3);
  if (w.endsWith('led')) return w.slice(0, -3) + 'le';
  if (w.endsWith('ted')) return w.slice(0, -3) + 'te';
  if (w.endsWith('sed')) return w.slice(0, -3) + 'se';
  if (w.endsWith('zed')) return w.slice(0, -3) + 'ze';
  if (w.endsWith('ed')) return w.slice(0, -2);
  if (w.endsWith('er')) return w.slice(0, -2);
  if (w.endsWith('ly')) return w.slice(0, -2);
  if (w.endsWith('zes')) return w.slice(0, -1); // criticizes → criticize
  if (w.endsWith('ses')) return w.slice(0, -1); // praises → praise
  if (w.endsWith('es')) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** split text into words at anything that is not a word character (hyphens, spaces, punctuation) */
function tokenize(text: string): string[] {
  return text.toLowerCase().split(new RegExp(`[^${WORD_CHARS}]+`, 'u')).filter(Boolean);
}

/**
 * which lines are not body: YAML frontmatter, and CAML attr lines with their indented
 * multi-line values; the one line reading behind `extractBodyText` and `maskNonBody`.
 * `frontmatter` is the content's block as twine's `getFrontmatter` reads it
 */
function nonBodyLines(lines: string[], frontmatter: twine.FrontmatterMatch): boolean[] {
  const nonBody: boolean[] = [];
  let inCamlValue: boolean = false;

  for (let i: number = 0; i < lines.length; i++) {
    const line: string = lines[i];
    // YAML frontmatter: `---` on line 0 opens, next `---` closes
    if (i <= frontmatter.line) { nonBody.push(true); continue; }
    // CAML attr line: `: key :: value` or `key :: value`
    if (line.match(/^:?\s*\w[\w-]*\s*::/)) {
      inCamlValue = true;
      nonBody.push(true);
      continue;
    }
    // CAML multi-line continuation: indented / blank lines after an attr
    if (inCamlValue) {
      if (line.match(/^\s{4,}/) || line.trim() === '') { nonBody.push(true); continue; }
      inCamlValue = false;
    }
    nonBody.push(false);
  }
  return nonBody;
}

/**
 * Strip a file's content down to plain body text: removes YAML frontmatter, CAML
 * attr lines (+ their indented multi-line values), and wikilinks/wikiembeds. The
 * line-based counterpart to `maskNonBody`: use this when you only need boolean /
 * word matching (`hasUnlinkedMention`); use `maskNonBody` when you need positions
 * (`findUnlinkedMentionPositions`), since it preserves offsets.
 */
export function extractBodyText(raw: string): string {
  const lines: string[] = raw.split('\n');
  const nonBody: boolean[] = nonBodyLines(lines, twine.getFrontmatter(raw));
  const bodyLines: string[] = lines.filter((_line: string, i: number): boolean => !nonBody[i]);
  // drop wikilinks / wikiembeds so linked references don't count as mentions
  return bodyLines.join('\n').replace(/!?\[\[[^\]]*\]\]/g, '');
}

// the last body checked. the fore scan checks every filename in a vault against one body,
// so each check after the first reuses that body's lowered text and stemmed words
let lastBody: BodyReading | null = null;

/**
 * Check if `filename` is mentioned in `bodyText`.
 *
 * @param filename - the filename to search for (without .md)
 * @param bodyText - the body text to search in (already stripped of attrs/links)
 * @param opts - matching options
 */
export function hasUnlinkedMention(
  filename: string,
  bodyText: string,
  opts: UnlinkedMatchOpts,
): boolean {
  if (!filename || !bodyText) return false;
  const nameLower: string = filename.toLowerCase();
  if (lastBody?.text !== bodyText) {
    lastBody = { text: bodyText, lower: bodyText.toLowerCase(), stems: null };
  }
  const body: BodyReading = lastBody;
  const textLower: string = body.lower;

  // generate name variants to search for
  const nameVariants: string[] = [nameLower];
  if (opts.hyphenAware && nameLower.includes('-')) {
    // also match with spaces instead of hyphens
    nameVariants.push(nameLower.replace(/-/g, ' '));
  }

  if (opts.stemming) {
    // stem-based matching: stem the filename parts and check against stemmed body words
    const nameParts: string[] = nameLower.split(/[-\s]+/);
    const nameStemmed: string[] = nameParts.map(simpleStem);
    if (!body.stems) {
      const bodyWords: string[] = tokenize(textLower);
      const bodyStemmed: string[] = bodyWords.map(simpleStem);
      body.stems = { list: bodyStemmed, words: null, scanned: false, text: null };
    }
    const stems: BodyStems = body.stems;

    // check if all stemmed name parts appear as stemmed body words (for multi-word
    // filenames like "analytic-reading", both "analytic" and "read" stems must appear)
    if (opts.wordBoundary) {
      if (!stems.words && !stems.scanned) {
        stems.scanned = true;
        return nameStemmed.every(ns => stems.list.includes(ns));
      }
      if (!stems.words) stems.words = new Set(stems.list);
      const words: Set<string> = stems.words;
      return nameStemmed.every(ns => words.has(ns));
    } else {
      // substring: check if any stemmed variant appears in stemmed body text
      if (stems.text === null) stems.text = stems.list.join(' ');
      const text: string = stems.text;
      return nameStemmed.every(ns => text.includes(ns));
    }
  }

  // non-stemming matching
  for (const variant of nameVariants) {
    if (opts.wordBoundary) {
      // word boundary: no word character glued to either side (word.ts)
      if (wholeWordMatches(variant, textLower, true).length > 0) return true;
    } else {
      // plain substring
      if (textLower.includes(variant)) return true;
    }
  }

  return false;
}

/** Length-preserving mask of the non-body regions (yaml frontmatter, caml attr
 *  lines with their values, wikirefs) so mention scans can run against RAW content:
 *  offsets stay aligned, but linked refs / metadata can't match. */
function maskNonBody(content: string): string {
  const lines: string[] = content.split('\n');
  const nonBody: boolean[] = nonBodyLines(lines, twine.getFrontmatter(content));
  const masked: string[] = lines.map((line: string, i: number): string => {
    return nonBody[i] ? '\0'.repeat(line.length) : line;
  });
  return masked.join('\n').replace(/!?\[\[[^\]\n]*\]\]/g, (s: string) => '\0'.repeat(s.length));
}

/**
 * Find every unlinked mention of `filename` in `content`: the position-bearing
 * sibling of `hasUnlinkedMention` behind the unlinked panes' context accordions.
 * Scans the RAW content (masked, see above) so occurrences slice directly with
 * `sliceRefContext(content, position, ..., length)`.
 */
export function findUnlinkedMentionPositions(
  filename: string,
  content: string,
  opts: UnlinkedMatchOpts,
): MentionOccurrence[] {
  if (!filename || !content) return [];
  const masked: string = maskNonBody(content).toLowerCase();
  const nameLower: string = filename.toLowerCase();

  const out: MentionOccurrence[] = [];

  if (opts.stemming) {
    // token-run matching: consecutive body tokens whose stems match the name
    // parts' stems in order anchor one occurrence spanning the run. Hyphens split
    // tokens, so a hyphenated word ('analytic-readings') is a run of its parts.
    const parts: string[] = nameLower.split(/[-\s]+/).map(simpleStem);
    const toks: { t: string; i: number }[] = [];
    const tokRe: RegExp = new RegExp(`[${WORD_CHARS}]+`, 'gu');
    let tm: RegExpExecArray | null;
    while ((tm = tokRe.exec(masked)) !== null) toks.push({ t: tm[0], i: tm.index });
    for (let i: number = 0; i < toks.length; i++) {
      let run: boolean = true;
      for (let j: number = 0; j < parts.length; j++) {
        const tok: { t: string; i: number } | undefined = toks[i + j];
        if (!tok || simpleStem(tok.t) !== parts[j]) { run = false; break; }
      }
      if (run) {
        const last: { t: string; i: number } = toks[i + parts.length - 1];
        out.push({ position: toks[i].i, length: last.i + last.t.length - toks[i].i });
        i += parts.length - 1;
      }
    }
    return out;
  }

  const variants: string[] = [nameLower];
  if (opts.hyphenAware && nameLower.includes('-')) {
    variants.push(nameLower.replace(/-/g, ' '));
  }
  for (const variant of variants) {
    if (opts.wordBoundary) {
      for (const w of wholeWordMatches(variant, masked, false)) {
        out.push({ position: w.index, length: w.length });
      }
      continue;
    }
    const re: RegExp = new RegExp(twine.escapeRegex(variant), 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(masked)) !== null) {
      out.push({ position: m.index, length: m[0].length });
    }
  }
  out.sort((a: MentionOccurrence, b: MentionOccurrence) => a.position - b.position);
  // drop overlapping variant matches (keep the earliest)
  return out.filter((o: MentionOccurrence, i: number): boolean => {
    return i === 0 || o.position >= out[i - 1].position + out[i - 1].length;
  });
}
