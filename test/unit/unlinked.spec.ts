import assert from 'node:assert/strict';

import { extractBodyText, simpleStem } from '../../src/lib/unlinked';


describe('unlinked', () => {

  describe('simpleStem()', () => {

    const testStem = (params: { word: string; expected: string }) => (): void => {
      assert.strictEqual(simpleStem(params.word), params.expected);
    };

    it('rewrite; -ising -> -ise', testStem({ word: 'realising', expected: 'realise' }));

    it('rewrite; -ating -> -ate', testStem({ word: 'creating', expected: 'create' }));

    it('rewrite; -tion -> -te', testStem({ word: 'creation', expected: 'create' }));

    it('rewrite; -sion -> -de', testStem({ word: 'decision', expected: 'decide' }));

    it('strip; -able', testStem({ word: 'readable', expected: 'read' }));

    it('strip; -ible', testStem({ word: 'flexible', expected: 'flex' }));

    it('rewrite; -ically -> -ic', testStem({ word: 'historically', expected: 'historic' }));

    it('rewrite; -ical -> -ic', testStem({ word: 'magical', expected: 'magic' }));

    it('strip; -ally', testStem({ word: 'basically', expected: 'basic' }));

    it('keep; -ize', testStem({ word: 'idealize', expected: 'idealize' }));

    it('keep; -ise', testStem({ word: 'idealise', expected: 'idealise' }));

    it('strip; -ous', testStem({ word: 'famous', expected: 'fam' }));

    it('strip; -ful', testStem({ word: 'useful', expected: 'use' }));

    it('rewrite; -led -> -le', testStem({ word: 'handled', expected: 'handle' }));

    it('strip; -er', testStem({ word: 'walker', expected: 'walk' }));

    it('rewrite; -zes -> -ze', testStem({ word: 'criticizes', expected: 'criticize' }));

    it('rewrite; -ses -> -se', testStem({ word: 'praises', expected: 'praise' }));

    it('case; lowered first', testStem({ word: 'Walked', expected: 'walk' }));

  });

  describe('extractBodyText()', () => {

    const testExtract = (params: { raw: string; expected: string }) => (): void => {
      assert.strictEqual(extractBodyText(params.raw), params.expected);
    };

    it('base; plain prose unchanged', testExtract({
      raw: 'a cat here\n'
         + 'more',
      expected: 'a cat here\n'
              + 'more',
    }));

    it('empty; empty in, empty out', testExtract({ raw: '', expected: '' }));

    it('yaml; frontmatter dropped', testExtract({
      raw: '---\n'
         + 'title: cat\n'
         + '---\n'
         + 'body',
      expected: 'body',
    }));

    it('yaml; a mid-file --- is prose, not frontmatter', testExtract({
      raw: 'intro\n'
         + '---\n'
         + 'more',
      expected: 'intro\n'
              + '---\n'
              + 'more',
    }));

    it('caml; `: key :: value` line dropped', testExtract({
      raw: ': tags :: cat\n'
         + 'body',
      expected: 'body',
    }));

    it('caml; `key :: value` line (no leading colon) dropped', testExtract({
      raw: 'tags :: cat\n'
         + 'body',
      expected: 'body',
    }));

    it('caml; indented and blank continuation lines dropped until prose resumes', testExtract({
      raw: ': tags ::\n'
         + '    cat\n'
         + '\n'
         + '    dog\n'
         + 'body',
      expected: 'body',
    }));

    it('wikiref; wikilink removed from the prose', testExtract({
      raw: 'see [[cat]] here',
      expected: 'see  here',
    }));

    it('wikiref; wikiembed removed from the prose', testExtract({
      raw: 'see ![[cat]] here',
      expected: 'see  here',
    }));

  });

});
