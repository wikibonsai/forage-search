/**
 * What a word is, for whole-word matching and for splitting prose into words: a run of
 * letters, digits and combining marks in any script. The one owner of that definition
 * behind `search()`'s whole-word spans and the unlinked-mention modes.
 */

import * as twine from '@wikibonsai/twine-utils';

/** the characters a word is made of, in any script: letters, digits and combining marks */
export const WORD_CHARS: string = '\\p{L}\\p{N}\\p{M}';

/** a whole-word match: where it starts in the text and how many code units it spans */
export interface WordMatch {
  index: number;
  length: number;
}

// whether a word character, or `_`, sits right before or right after a position. built
// once, since a `\p{...}` class costs far more to compile than a scan costs to run. case
// folding moves no character into or out of the class, so one pair serves both cases
const GLUED_BEFORE: RegExp = new RegExp(`(?<=[${WORD_CHARS}_])`, 'uy');
const GLUED_AFTER: RegExp = new RegExp(`(?=[${WORD_CHARS}_])`, 'uy');

/**
 * every match of `term`, taken literally, with no word character and no `_` glued to
 * either side: leftmost first, none overlapping. `ignoreCase` folds case the way a
 * regex's `i` flag does. an empty term matches nothing
 */
export function wholeWordMatches(term: string, text: string, ignoreCase: boolean): WordMatch[] {
  if (!term) return [];
  // `u` accepts the escapes `twine.escapeRegex` writes because it escapes only regex
  // syntax characters, never `-` or `/`
  const literal: RegExp = new RegExp(twine.escapeRegex(term), ignoreCase ? 'giu' : 'gu');
  const out: WordMatch[] = [];
  let m: RegExpExecArray | null;
  while ((m = literal.exec(text)) !== null) {
    GLUED_BEFORE.lastIndex = m.index;
    GLUED_AFTER.lastIndex = m.index + m[0].length;
    if (!GLUED_BEFORE.test(text) && !GLUED_AFTER.test(text)) {
      out.push({ index: m.index, length: m[0].length });
      continue;
    }
    // a glued match can hide a whole word that starts inside it: look again one character on
    literal.lastIndex = m.index + (m[0].codePointAt(0)! > 0xffff ? 2 : 1);
  }
  return out;
}
