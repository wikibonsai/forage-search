import assert from 'node:assert/strict';

import * as forage from '../../src/index';


/* eslint-disable @stylistic/max-len -- the mode rows stay whole */
const ALL_OFF: forage.UnlinkedMatchOpts = { wordBoundary: false, hyphenAware: false, stemming: false };
const WORD: forage.UnlinkedMatchOpts = { wordBoundary: true, hyphenAware: false, stemming: false };
const HYPHEN: forage.UnlinkedMatchOpts = { wordBoundary: true, hyphenAware: true, stemming: false };
const STEM: forage.UnlinkedMatchOpts = { wordBoundary: true, hyphenAware: false, stemming: true };
const ALL_ON: forage.UnlinkedMatchOpts = { wordBoundary: true, hyphenAware: true, stemming: true };
/* eslint-enable @stylistic/max-len */

interface MentionCase {
  filename: string;
  /** the RAW file content */
  content: string;
  opts: forage.UnlinkedMatchOpts;
  expected: {
    /** hasUnlinkedMention over extractBodyText(content) */
    mentioned: boolean;
    occurrences: forage.MentionOccurrence[];
  };
}

// a file reads two ways: yes or no over the stripped body, and positions in the raw text
describe(
  'contract: an unlinked mention is a name in a file\'s prose, outside links and metadata',
  () => {

    const testMention = (params: MentionCase) => (): void => {
      const body: string = forage.extractBodyText(params.content);
      const actual: MentionCase['expected'] = {
        mentioned: forage.hasUnlinkedMention(params.filename, body, params.opts),
        occurrences: forage.findUnlinkedMentionPositions(
          params.filename,
          params.content,
          params.opts,
        ),
      };
      assert.deepStrictEqual(actual, params.expected);
    };

    describe('happy path', () => {

      it('a name in prose is mentioned, at its position in the raw text', testMention({
        filename: 'cat',
        content: ': tags :: pets\n'
               + '\n'
               + 'the cat sat',
        opts: WORD,
        expected: { mentioned: true, occurrences: [{ position: 20, length: 3 }] },
      }));

      it('every occurrence is found, in order', testMention({
        filename: 'cat',
        content: 'a cat and a Cat',
        opts: WORD,
        expected: {
          mentioned: true,
          occurrences: [{ position: 2, length: 3 }, { position: 12, length: 3 }],
        },
      }));

      it('with every mode off, a name inside a larger word is mentioned', testMention({
        filename: 'cat',
        content: 'concatenate',
        opts: ALL_OFF,
        expected: { mentioned: true, occurrences: [{ position: 3, length: 3 }] },
      }));

      it('hyphenAware: a hyphenated name is mentioned in its spaced form', testMention({
        filename: 'analytic-reading',
        content: 'on analytic reading',
        opts: HYPHEN,
        expected: { mentioned: true, occurrences: [{ position: 3, length: 16 }] },
      }));

      it('stemming: an inflected form of the name is mentioned', testMention({
        filename: 'criticize',
        content: 'she criticizes it',
        opts: STEM,
        expected: { mentioned: true, occurrences: [{ position: 4, length: 10 }] },
      }));

      it('stemming: a hyphenated name written as is is mentioned', testMention({
        filename: 'analytic-reading',
        content: 'on analytic-reading',
        opts: STEM,
        expected: { mentioned: true, occurrences: [{ position: 3, length: 16 }] },
      }));

      it('a hyphenated name with every mode on finds the inflected, spaced form', testMention({
        filename: 'analytic-reading',
        content: 'on analytic readings of texts',
        opts: ALL_ON,
        expected: { mentioned: true, occurrences: [{ position: 3, length: 17 }] },
      }));

    });

    describe('edge', () => {

      it('a name only inside a wikilink is not a mention', testMention({
        filename: 'cat',
        content: 'see [[cat]]',
        opts: WORD,
        expected: { mentioned: false, occurrences: [] },
      }));

      it('a name only inside a wikiembed is not a mention', testMention({
        filename: 'cat',
        content: 'see ![[cat]]',
        opts: WORD,
        expected: { mentioned: false, occurrences: [] },
      }));

      it('a name only in yaml frontmatter is not a mention', testMention({
        filename: 'cat',
        content: '---\n'
               + 'title: cat\n'
               + '---\n'
               + 'body',
        opts: WORD,
        expected: { mentioned: false, occurrences: [] },
      }));

      it('a name only in yaml frontmatter with crlf line endings is not a mention', testMention({
        filename: 'cat',
        content: '---\r\n'
               + 'title: cat\r\n'
               + '---\r\n'
               + 'body',
        opts: WORD,
        expected: { mentioned: false, occurrences: [] },
      }));

      it('a name only on a caml attribute line is not a mention', testMention({
        filename: 'cat',
        content: ': tags :: cat\n'
               + 'body',
        opts: WORD,
        expected: { mentioned: false, occurrences: [] },
      }));

      it('a name inside a larger word is not a whole-word mention', testMention({
        filename: 'cat',
        content: 'concatenate',
        opts: WORD,
        expected: { mentioned: false, occurrences: [] },
      }));

      it(
        'stemming with a word boundary: a name inside a larger word is not a mention',
        testMention({
          filename: 'cat',
          content: 'concatenate',
          opts: STEM,
          expected: { mentioned: false, occurrences: [] },
        }),
      );

      it('without hyphenAware, the spaced form of a hyphenated name is not a mention', testMention({
        filename: 'analytic-reading',
        content: 'on analytic reading',
        opts: WORD,
        expected: { mentioned: false, occurrences: [] },
      }));

      it('a spaced form that overlaps an earlier hyphenated one is dropped', testMention({
        filename: 'bora-bora',
        content: 'bora-bora bora',
        opts: HYPHEN,
        expected: { mentioned: true, occurrences: [{ position: 0, length: 9 }] },
      }));

      it('an empty name is never mentioned', testMention({
        filename: '',
        content: 'anything',
        opts: WORD,
        expected: { mentioned: false, occurrences: [] },
      }));

      it('an empty file mentions nothing', testMention({
        filename: 'cat',
        content: '',
        opts: WORD,
        expected: { mentioned: false, occurrences: [] },
      }));

      it('a name only in an indented caml value is not a mention', testMention({
        filename: 'cat',
        content: ': tags ::\n'
               + '    cat\n',
        opts: WORD,
        expected: { mentioned: false, occurrences: [] },
      }));

      it('a name only on a caml line whose key starts with `_` is not a mention', testMention({
        filename: 'cat',
        content: '_tag :: cat\n',
        opts: WORD,
        expected: { mentioned: false, occurrences: [] },
      }));

      it(
        'an unclosed frontmatter fence is ordinary note text: the name after it is a mention',
        testMention({
          filename: 'cat',
          content: '---\n'
                 + 'the cat\n',
          opts: WORD,
          expected: { mentioned: true, occurrences: [{ position: 8, length: 3 }] },
        }),
      );

      it('a --- block holding one text line is markdown: the name in it is a mention', testMention({
        filename: 'cat',
        content: '---\n'
               + 'the cat\n'
               + '---\n'
               + 'body\n',
        opts: WORD,
        expected: { mentioned: true, occurrences: [{ position: 8, length: 3 }] },
      }));

      it('a `----` on line 0 is no fence: the name after it is a mention', testMention({
        filename: 'cat',
        content: '----\n'
               + 'the cat\n',
        opts: WORD,
        expected: { mentioned: true, occurrences: [{ position: 9, length: 3 }] },
      }));

      it(
        'a `---` after a leading space on line 0 is no fence: the name after it is a mention',
        testMention({
          filename: 'cat',
          content: ' ---\n'
                 + 'the cat\n',
          opts: WORD,
          expected: { mentioned: true, occurrences: [{ position: 9, length: 3 }] },
        }),
      );

      it('a non-ascii name in prose is a whole-word mention', testMention({
        filename: 'café',
        content: 'at the café',
        opts: WORD,
        expected: { mentioned: true, occurrences: [{ position: 7, length: 4 }] },
      }));

      it('a non-ascii name next to punctuation is a whole-word mention', testMention({
        filename: 'café',
        content: '(café), then',
        opts: WORD,
        expected: { mentioned: true, occurrences: [{ position: 1, length: 4 }] },
      }));

      it('a non-ascii name inside a larger word is not a whole-word mention', testMention({
        filename: 'café',
        content: 'the cafés',
        opts: WORD,
        expected: { mentioned: false, occurrences: [] },
      }));

      it('a cjk name set off by cjk punctuation is a whole-word mention', testMention({
        filename: '東京',
        content: '行く。東京、大阪',
        opts: WORD,
        expected: { mentioned: true, occurrences: [{ position: 3, length: 2 }] },
      }));

      it(
        'a name ending in punctuation is a whole-word mention when nothing is glued to it',
        testMention({
          filename: 'c++',
          content: 'learn c++ now',
          opts: WORD,
          expected: { mentioned: true, occurrences: [{ position: 6, length: 3 }] },
        }),
      );

      it(
        'a name followed by a combining accent mark is not a whole-word mention',
        testMention({
          filename: 'cafe',
          content: 'the café',
          opts: WORD,
          expected: { mentioned: false, occurrences: [] },
        }),
      );

      it('a name glued to `_` on either side is not a whole-word mention', testMention({
        filename: 'cat',
        content: 'my_cat and cat_box',
        opts: WORD,
        expected: { mentioned: false, occurrences: [] },
      }));

      it(
        'a name after a letter outside the basic multilingual plane is not a whole-word mention',
        testMention({
          filename: 'cat',
          content: '𝒜cat',
          opts: WORD,
          expected: { mentioned: false, occurrences: [] },
        }),
      );

      it('a name between emoji is a whole-word mention', testMention({
        filename: 'cat',
        content: '😀cat😀',
        opts: WORD,
        expected: { mentioned: true, occurrences: [{ position: 2, length: 3 }] },
      }));

      it('a whole-word mention that starts inside a glued match is found', testMention({
        filename: 'ab-ab',
        content: 'xab-ab-ab',
        opts: WORD,
        expected: { mentioned: true, occurrences: [{ position: 4, length: 5 }] },
      }));

      it('stemming: a non-ascii name in prose is mentioned', testMention({
        filename: 'café',
        content: 'at the café',
        opts: STEM,
        expected: { mentioned: true, occurrences: [{ position: 7, length: 4 }] },
      }));

      it('stemming: a cjk name set off by cjk punctuation is mentioned', testMention({
        filename: '東京',
        content: '行く。東京、大阪',
        opts: STEM,
        expected: { mentioned: true, occurrences: [{ position: 3, length: 2 }] },
      }));

    });

  },
);
