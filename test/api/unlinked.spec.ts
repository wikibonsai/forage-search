import assert from 'node:assert/strict';

import {
  simpleStem,
  hasUnlinkedMention,
  findUnlinkedMentionPositions,
  type UnlinkedMatchOpts,
} from '../../src/index';


const ALL_OFF: UnlinkedMatchOpts = { wordBoundary: false, hyphenAware: false, stemming: false };
const WORD_ONLY: UnlinkedMatchOpts = { wordBoundary: true, hyphenAware: false, stemming: false };
const HYPHEN_ONLY: UnlinkedMatchOpts = { wordBoundary: false, hyphenAware: true, stemming: false };
const STEM_ONLY: UnlinkedMatchOpts = { wordBoundary: false, hyphenAware: false, stemming: true };
const WORD_HYPHEN: UnlinkedMatchOpts = { wordBoundary: true, hyphenAware: true, stemming: false };
const ALL_ON: UnlinkedMatchOpts = { wordBoundary: true, hyphenAware: true, stemming: true };

interface ScaleCase {
  /** how many distinct filenames to check */
  names: number;
  /** how many words the one body holds */
  words: number;
  opts: UnlinkedMatchOpts;
  /** the most ms checking every filename may take */
  maxMs: number;
}

describe('unlinked', () => {

  describe('simpleStem()', () => {

    // each pair: [word, its stem]
    const testStem = (pairs: Array<[string, string]>) => (): void => {
      for (const [word, stem] of pairs) {
        assert.strictEqual(simpleStem(word), stem);
      }
    };

    it('strip; -s', testStem([['cats', 'cat'], ['dogs', 'dog']]));

    it('strip; -es', testStem([['boxes', 'box'], ['watches', 'watch']]));

    it('strip; -ed', testStem([['walked', 'walk'], ['jumped', 'jump']]));

    it('strip; -ing', testStem([['walking', 'walk'], ['running', 'runn']]));

    it('strip; -ly', testStem([['quickly', 'quick']]));

    it('strip; -ment', testStem([['movement', 'move']]));

    it('strip; -ness', testStem([['darkness', 'dark']]));

    it('rewrite; -izing -> -ize',
      testStem([['criticizing', 'criticize'], ['organizing', 'organize']]));

    it('rewrite; -ies -> -y', testStem([['categories', 'category'], ['stories', 'story']]));

    it('rewrite; -ying -> -y', testStem([['studying', 'study']]));

    it('rewrite; -zed -> -ze', testStem([['criticized', 'criticize']]));

    it('rewrite; -ted -> -te', testStem([['created', 'create']]));

    it('rewrite; -sed -> -se', testStem([['praised', 'praise']]));

    it('guard; -ss not stripped', testStem([['class', 'class'], ['grass', 'grass']]));

    it('double pass; two suffix layers stripped (movements -> move)',
      testStem([['movements', 'move'], ['readings', 'read']]));

    it('base; unsuffixed word unchanged', testStem([['cat', 'cat'], ['run', 'run']]));

    it('empty; empty in, empty out', testStem([['', '']]));

  });

  describe('hasUnlinkedMention()', () => {

    // whether `filename` is mentioned in `text` under `opts`
    const testMention = (
      filename: string,
      text: string,
      opts: UnlinkedMatchOpts,
      expd: boolean,
    ) => (): void => {
      assert.strictEqual(hasUnlinkedMention(filename, text, opts), expd);
    };

    describe('substring (all opts off)', () => {

      it('base; exact substring', testMention('cat', 'I have a cat here', ALL_OFF, true));

      it('inside words; matches (no boundary)',
        testMention('cat', 'concatenate these', ALL_OFF, true));

      it('case; insensitive', testMention('Cat', 'i have a CAT', ALL_OFF, true));

      it('no match', testMention('dog', 'I have a cat', ALL_OFF, false));

      it('empty; body text; no match', testMention('cat', '', ALL_OFF, false));

      it(
        'empty; filename; no match in ANY mode (guard mirrors findUnlinkedMentionPositions)',
        () => {
          assert.strictEqual(hasUnlinkedMention('', 'any text at all', ALL_OFF), false);
          assert.strictEqual(hasUnlinkedMention('', 'any text at all', WORD_ONLY), false);
          assert.strictEqual(hasUnlinkedMention('', 'any text at all', HYPHEN_ONLY), false);
          assert.strictEqual(hasUnlinkedMention('', 'any text at all', STEM_ONLY), false);
          assert.strictEqual(hasUnlinkedMention('', 'any text at all', ALL_ON), false);
        },
      );

    });

    describe('word boundary', () => {

      it('whole word; matches', testMention('cat', 'I have a cat here', WORD_ONLY, true));

      it('substring inside word; rejected',
        testMention('cat', 'concatenate these', WORD_ONLY, false));

    });

    describe('hyphen-aware', () => {

      it('hyphenated name; spaced form matches',
        testMention('analytic-reading', 'about analytic reading skills', HYPHEN_ONLY, true));

      it('hyphenated name; hyphenated form matches',
        testMention('analytic-reading', 'about analytic-reading skills', HYPHEN_ONLY, true));

      it('non-hyphenated name; unaffected',
        testMention('criticize', 'how to criticize', HYPHEN_ONLY, true));

    });

    describe('stemming', () => {

      it('inflected forms; match', () => {
        assert.strictEqual(
          hasUnlinkedMention('criticize', 'she criticizes everything', STEM_ONLY),
          true,
        );
        assert.strictEqual(
          hasUnlinkedMention('criticize', 'criticizing the work', STEM_ONLY),
          true,
        );
        assert.strictEqual(
          hasUnlinkedMention('criticize', 'he criticized it', STEM_ONLY),
          true,
        );
      });

      it('base form; matches', testMention('criticize', 'to criticize well', STEM_ONLY, true));

      it('unrelated words; no match',
        testMention('criticize', 'the dog ran fast', STEM_ONLY, false));

      it('multi-word hyphenated filename; inflected match (all opts on)',
        testMention('analytic-reading', 'analytical readings are important', ALL_ON, true));

    });

    describe('combined (all opts on)', () => {

      // "criticizing" stems to "criticize", word boundary match
      it('word boundary + hyphen + stem',
        testMention('criticize', 'she was criticizing it', ALL_ON, true));

      // "categorize" stems differently from "cat"
      it('partial word; rejected even w/ stem',
        testMention('cat', 'categorize these items', ALL_ON, false));

    });

    // the fore scan checks every filename in a vault against the one open body, so a
    // single check must cost little: a few thousand names read in well under a second
    describe('scale', () => {

      // the body's words; no generated filename is made of them
      const WORDS: string[] = [
        'the', 'garden', 'grows', 'slowly', 'under', 'patient', 'hands', 'and', 'quiet', 'light',
      ];

      const testScale = (params: ScaleCase) => function (this: Mocha.Context): void {
        this.timeout(20_000);
        const body: string = Array.from(
          { length: params.words },
          (_: unknown, i: number): string => WORDS[i % WORDS.length],
        ).join(' ');
        const start: number = performance.now();
        for (let i: number = 0; i < params.names; i++) {
          hasUnlinkedMention(`topic-${i}-note`, body, params.opts);
        }
        const elapsed: number = performance.now() - start;
        assert.ok(elapsed < params.maxMs, `${params.names} names took ${elapsed.toFixed(0)}ms`);
      };

      it('scale; word boundary + hyphen-aware; 3000 names against one body', testScale({
        names: 3000,
        words: 500,
        opts: WORD_HYPHEN,
        maxMs: 500,
      }));

      it('scale; stemming + word boundary; 3000 names against one body', testScale({
        names: 3000,
        words: 3000,
        opts: ALL_ON,
        maxMs: 500,
      }));

      it('scale; stemming as substring; 3000 names against one body', testScale({
        names: 3000,
        words: 3000,
        opts: STEM_ONLY,
        maxMs: 500,
      }));

    });

  });

  describe('findUnlinkedMentionPositions()', () => {

    const opts: UnlinkedMatchOpts = { wordBoundary: true, hyphenAware: true, stemming: false };

    // exactly one 'analytic-reading' occurrence in `content`, starting where `at` first appears
    const testOneOccurrence = (content: string, at: string) => (): void => {
      const occ = findUnlinkedMentionPositions('analytic-reading', content, opts);
      assert.strictEqual(occ.length, 1);
      assert.strictEqual(occ[0].position, content.indexOf(at));
    };

    it('base; position + length', () => {
      const content = 'thinking about analytic-reading today.\n';
      const occ = findUnlinkedMentionPositions('analytic-reading', content, opts);
      assert.deepStrictEqual(occ, [
        { position: content.indexOf('analytic'), length: 'analytic-reading'.length },
      ]);
    });

    it('hyphen-aware; spaced form; length of the found form', () => {
      const content = 'notes on analytic reading practice.\n';
      const occ = findUnlinkedMentionPositions('analytic-reading', content, opts);
      assert.deepStrictEqual(occ, [
        { position: content.indexOf('analytic'), length: 'analytic reading'.length },
      ]);
    });

    it('case; insensitive; position at the found casing',
      testOneOccurrence('Analytic-Reading matters.\n', 'Analytic-Reading'));

    it('skip; inside wikirefs (those are LINKED)', testOneOccurrence(
      'see [[analytic-reading]] and also analytic-reading in prose.\n',
      'analytic-reading in',
    ));

    it('skip; caml attr lines + yaml frontmatter', testOneOccurrence(
      '---\n'
    + 'title: analytic-reading\n'
    + '---\n'
    + ': rel :: analytic-reading\n'
    + 'prose analytic-reading here\n',
      'analytic-reading here',
    ));

    it('skip; inside wikiembeds (![[...]])', testOneOccurrence(
      '![[analytic-reading]] embed, then analytic-reading prose\n',
      'analytic-reading prose',
    ));

    it(
      'skip; inline typed link masks only the bracketed target, surrounding prose still scans',
      testOneOccurrence(
        'see :rel::[[analytic-reading]] inline, analytic-reading prose\n',
        'analytic-reading prose',
      ),
    );

    it('hyphen-aware; both forms found as separate occurrences', () => {
      const content = 'analytic-reading and analytic reading';
      const occ = findUnlinkedMentionPositions('analytic-reading', content, opts);
      assert.deepStrictEqual(occ.map(o => o.position), [0, 21]);
      assert.strictEqual(occ.every(o => o.length === 16), true);
    });

    it('word boundary; no match inside larger words; loose matches without', () => {
      const content = 'reanalytic-readings everywhere\n';
      assert.strictEqual(findUnlinkedMentionPositions('analytic-reading', content, opts).length, 0);
      const loose = findUnlinkedMentionPositions(
        'analytic-reading', content, { ...opts, wordBoundary: false },
      );
      assert.strictEqual(loose.length, 1);
    });

    it('multi; occurrences in order', () => {
      const content = 'wisp early. later wisp again.\n';
      const occ = findUnlinkedMentionPositions('wisp', content, opts);
      assert.deepStrictEqual(occ.map(o => o.position), [0, content.indexOf('wisp again')]);
    });

    it('stemming; anchors the inflected token run', () => {
      const content = 'she was criticizing unsound arguments\n';
      const occ = findUnlinkedMentionPositions('criticize-unsound-argument', content,
        { wordBoundary: true, hyphenAware: true, stemming: true });
      assert.strictEqual(occ.length, 1);
      assert.strictEqual(occ[0].position, content.indexOf('criticizing'));
      assert.strictEqual(occ[0].length, 'criticizing unsound arguments'.length);
    });

    it('stemming; token run must match name-part ORDER', () => {
      const content = 'reading analytic stuff\n';
      const occ = findUnlinkedMentionPositions('analytic-reading', content,
        { wordBoundary: true, hyphenAware: true, stemming: true });
      assert.deepStrictEqual(occ, []);
    });

    it('stemming; single hyphenated token carries the whole run', () => {
      const content = 'analytic-readings are important\n';
      const occ = findUnlinkedMentionPositions('analytic-reading', content,
        { wordBoundary: true, hyphenAware: true, stemming: true });
      assert.deepStrictEqual(occ, [{ position: 0, length: 'analytic-readings'.length }]);
    });

    it('empty; empty inputs -> empty', () => {
      assert.deepStrictEqual(findUnlinkedMentionPositions('', 'text', opts), []);
      assert.deepStrictEqual(findUnlinkedMentionPositions('name', '', opts), []);
    });

  });

});
