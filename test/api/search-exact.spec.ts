import assert from 'node:assert/strict';

import { createSearchIndex } from '../../src/index';
import type { SearchQueryOpts } from '../../src/index';


// exact char-matching tier: literal substring, whole-word, and case-sensitive
// matching (see README "search kinds").

const FILES: Record<string, string> = {
  '/vault/hello.md': '# Hello World\n'
                   + '\n'
                   + 'This is a test file.\n'
                   + 'It has multiple lines.',
  '/vault/notes/garden.md': '# Digital Garden\n'
                          + '\n'
                          + 'A digital garden is a collection of notes.\n'
                          + 'Gardens grow over time.',
  '/vault/case.md': '# Case Test\n'
                  + '\n'
                  + 'Foo BAR baz FooBar FOOBAR foobar',
};

describe('search() -- exact', () => {

  describe('substring', () => {

    const idx = createSearchIndex(FILES);

    it('base; literal substring match', () => {
      const results = idx.search('digital garden').hits;
      assert.strictEqual(results.length, 1);
      assert.strictEqual(results[0].path, '/vault/notes/garden.md');
    });

  });

  describe('whole-word', () => {

    // 'cat' appears as a whole word in one file, only as a substring in the other
    const wIdx = createSearchIndex({
      '/w/whole.md': 'the cat sat on the mat',
      '/w/sub.md': 'concatenate the scattered catalog',
    });

    // the sorted hit paths for `query` under `opts`
    const testPaths = (
      query: string,
      opts: SearchQueryOpts | undefined,
      expd: string[],
    ) => (): void => {
      const paths = wIdx.search(query, opts).hits.map(r => r.path).sort();
      assert.deepStrictEqual(paths, expd);
    };

    it('off (default); substring-matches inside words',
      testPaths('cat', undefined, ['/w/sub.md', '/w/whole.md']));

    it('opts; wholeWord toggle; only complete-word matches',
      testPaths('cat', { wholeWord: true }, ['/w/whole.md']));

    it('query syntax; space-padded ( term ); whole-word (honors the habit)',
      testPaths(' cat ', undefined, ['/w/whole.md']));

    it('query syntax; quoted ("term"); whole-word', testPaths('"cat"', undefined, ['/w/whole.md']));

  });

  describe('quoted phrase (exact adjacency)', () => {

    const pIdx = createSearchIndex({
      '/p/both.md': '# Digital Garden\n'
                  + '\n'
                  + 'A digital garden is a collection of notes.\n'
                  + 'Gardens grow over time.',
      '/p/split.md': 'digital things\n'
                   + 'the garden here',
    });

    it('quoted multi-word = exact adjacent phrase (words split across lines do NOT match)', () => {
      const paths = pIdx.search('"digital garden"').hits.map(r => r.path).sort();
      assert.deepStrictEqual(paths, ['/p/both.md']);   // split.md has both words, but not adjacent
    });

    it(
      'quoted multi-word; partial-word forms excluded ("Gardens" line has no whole-word hit)',
      () => {
        const results = pIdx.search('"digital garden"').hits;
        const both = results.find(r => r.path === '/p/both.md')!;
        const lineTexts = both.matches.map(m => m.lineText);
        assert.ok(!lineTexts.includes('Gardens grow over time.'));
      },
    );

    it('the phrase highlights as ONE span of the full phrase length (precise form)', () => {
      const bodyLine = pIdx.search('"digital garden"').hits
        .find(r => r.path === '/p/both.md')!.matches
        .find(m => m.lineText === 'A digital garden is a collection of notes.')!;
      assert.strictEqual(bodyLine.spans.length, 1);
      assert.strictEqual(bodyLine.spans[0].length, 'digital garden'.length);
    });

  });

  describe('case', () => {

    const idx = createSearchIndex(FILES);

    it('insensitive by default', () => {
      const results = idx.search('hello').hits;
      const result = results.find(r => r.path === '/vault/hello.md')!;
      assert.notStrictEqual(result, undefined);
      assert.ok(result.matches.length >= 1);
    });

    it('opts; caseSensitive; only exact-case matches', () => {
      const insensitive = idx.search('foobar').hits;
      const sensitive = idx.search('foobar', { caseSensitive: true }).hits;
      const insensitiveResult = insensitive.find(r => r.path === '/vault/case.md')!;
      const sensitiveResult = sensitive.find(r => r.path === '/vault/case.md')!;
      // all occurrences are on one line, so compare span counts
      const insensitiveSpans = insensitiveResult.matches.reduce((n, m) => n + m.spans.length, 0);
      const sensitiveSpans = sensitiveResult.matches.reduce((n, m) => n + m.spans.length, 0);
      assert.ok(insensitiveSpans > sensitiveSpans);
    });

    it(
      'opts; caseSensitive; retrieval becomes whole-TOKEN (no prefix) — substring queries miss',
      () => {
        // 'gard' finds garden.md by prefix in the default path, but caseSensitive
        // switches MiniSearch to exact tokens, and no token 'gard' exists
        assert.deepStrictEqual(idx.search('gard', { caseSensitive: true }).hits, []);
      },
    );

    it(
      'opts; caseSensitive; candidates retrieved case-blind, then dropped w/o a literal-case hit',
      () => {
        // token retrieval lowercases the query ('GARDEN' → 'garden' candidates),
        // but the literal-confirmation pass finds no uppercase occurrence
        assert.deepStrictEqual(idx.search('GARDEN', { caseSensitive: true }).hits, []);
      },
    );

    it('combined; wholeWord + caseSensitive', () => {
      const cIdx = createSearchIndex({ '/c/a.md': 'Cat CAT cat' });
      const results = cIdx.search('cat', { wholeWord: true, caseSensitive: true }).hits;
      assert.strictEqual(results[0].matches[0].spans.length, 1);
      assert.strictEqual(results[0].matches[0].spans[0].col, 8);
    });

  });

});
