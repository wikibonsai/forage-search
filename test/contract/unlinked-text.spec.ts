import assert from 'node:assert/strict';

import * as forage from '../../src/index';


interface StemCase {
  word: string;
  expected: string;
}

interface BodyTextCase {
  raw: string;
  expected: string;
}

describe('contract: words are stemmed and file text is stripped to prose', () => {

  describe('simpleStem()', () => {

    const testStem = (params: StemCase) => (): void => {
      assert.strictEqual(forage.simpleStem(params.word), params.expected);
    };

    describe('happy path', () => {

      it('a plain ending is stripped', testStem({
        word: 'walked',
        expected: 'walk',
      }));

      it('an ending is rewritten to its base form', testStem({
        word: 'criticizing',
        expected: 'criticize',
      }));

      it('two endings are stripped, one per pass', testStem({
        word: 'movements',
        expected: 'move',
      }));

    });

    describe('edge', () => {

      it('the word is lowered first', testStem({
        word: 'Cats',
        expected: 'cat',
      }));

      it('a double s ending is kept', testStem({
        word: 'glass',
        expected: 'glass',
      }));

      it('a word with no ending is unchanged', testStem({
        word: 'cat',
        expected: 'cat',
      }));

      it('an empty word stays empty', testStem({
        word: '',
        expected: '',
      }));

    });

  });

  describe('extractBodyText()', () => {

    const testBodyText = (params: BodyTextCase) => (): void => {
      assert.strictEqual(forage.extractBodyText(params.raw), params.expected);
    };

    describe('happy path', () => {

      it('prose comes back as it is', testBodyText({
        raw: 'a note\n'
           + '\n'
           + 'more prose',
        expected: 'a note\n'
                + '\n'
                + 'more prose',
      }));

      it('yaml frontmatter is dropped', testBodyText({
        raw: '---\n'
           + 'title: x\n'
           + '---\n'
           + 'body',
        expected: 'body',
      }));

      it('a caml attribute line is dropped', testBodyText({
        raw: ': tags :: x\n'
           + 'body',
        expected: 'body',
      }));

      it('a wikilink is dropped from the prose', testBodyText({
        raw: 'a [[b]] c',
        expected: 'a  c',
      }));

      it('a wikiembed is dropped from the prose', testBodyText({
        raw: 'a ![[b]] c',
        expected: 'a  c',
      }));

    });

    describe('edge', () => {

      it('a caml line with no leading colon is dropped', testBodyText({
        raw: 'tags :: x\n'
           + 'body',
        expected: 'body',
      }));

      it('a caml line whose key starts with `_` is dropped', testBodyText({
        raw: '_tag :: x\n'
           + 'body',
        expected: 'body',
      }));

      it(
        'indented and blank lines after a caml line are dropped until prose resumes',
        testBodyText({
          raw: ': a :: b\n'
             + '    c\n'
             + '\n'
             + 'prose',
          expected: 'prose',
        }),
      );

      it('a wikiattr inside a line drops only its wikilink', testBodyText({
        raw: 'see :rel::[[x]] inline',
        expected: 'see :rel:: inline',
      }));

      it('yaml frontmatter with crlf line endings is dropped', testBodyText({
        raw: '---\r\n'
           + 'title: x\r\n'
           + '---\r\n'
           + 'body',
        expected: 'body',
      }));

      it('a --- past the first line is prose, not frontmatter', testBodyText({
        raw: 'body\n'
           + '---\n'
           + 'x\n'
           + '---',
        expected: 'body\n'
                + '---\n'
                + 'x\n'
                + '---',
      }));

      it('an unclosed frontmatter fence is prose: nothing is dropped', testBodyText({
        raw: '---\n'
           + 'title: x\n'
           + 'body',
        expected: '---\n'
                + 'title: x\n'
                + 'body',
      }));

      it('a `----` on line 0 is no fence: nothing is dropped', testBodyText({
        raw: '----\n'
           + 'body',
        expected: '----\n'
                + 'body',
      }));

      it('an empty file is empty', testBodyText({
        raw: '',
        expected: '',
      }));

    });

  });

});
