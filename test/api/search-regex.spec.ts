import assert from 'node:assert/strict';

import { createSearchIndex } from '../../src/index';


// regex tier: explicit /pattern/ syntax (or opts.useRegex) → linear corpus scan
// with native RegExp; bypasses the MiniSearch token index (see README "search kinds").

describe('search() -- regex', () => {

  const rIdx = createSearchIndex({
    '/r/a.md': 'the cat and the bat sat on a mat',
    '/r/b.md': 'dogs run in the park',
  });

  describe('query syntax (/pattern/)', () => {

    it('base; wildcard (.); matches all occurrences, not the literal', () => {
      const results = rIdx.search('/.at/').hits;
      assert.deepStrictEqual(results.map(r => r.path), ['/r/a.md']);
      const spans = results[0].matches.flatMap(m => m.spans);
      assert.strictEqual(spans.length, 4);   // cat, bat, sat, mat
    });

    it('alternation (|); spans multiple files', () => {
      const paths = rIdx.search('/c.t|d.g/').hits.map(r => r.path).sort();
      assert.deepStrictEqual(paths, ['/r/a.md', '/r/b.md']);
    });

    it('invalid pattern; empty hits + an error (never a silent no-match)', () => {
      const r = rIdx.search('/(unclosed/');
      assert.deepStrictEqual(r.hits, []);
      assert.match(r.errors[0], /invalid regex/i);
    });

    it('empty wrapper (//); NOT regex syntax (needs ≥1 char); falls through to literal', () => {
      assert.deepStrictEqual(rIdx.search('//').hits, []);
    });

    it('empty alternation branch (/cat|/); zero-width branch ignored; behaves like /cat/', () => {
      const results = rIdx.search('/cat|/').hits;
      assert.deepStrictEqual(results.map(r => r.path), ['/r/a.md']);
      const spans = results[0].matches.flatMap(m => m.spans);
      assert.deepStrictEqual(spans, rIdx.search('/cat/').hits[0].matches.flatMap(m => m.spans));
    });

  });

  describe('behavior', () => {

    it('per-line evaluation; ^ anchors each line, not the file', () => {
      const idx = createSearchIndex({
        '/b/todo.md': '# Todo\n'
                    + '- buy milk\n'
                    + '- write tests\n'
                    + '- fix bugs',
      });
      const results = idx.search('/^- /').hits;
      assert.strictEqual(results.length, 1);
      assert.strictEqual(results[0].matches.length, 3);
      assert.strictEqual(results[0].matches.every(m => m.spans[0].col === 0), true);
    });

    it('zero-width-only pattern; no spans, no results, no hang', () => {
      assert.deepStrictEqual(rIdx.search('/q*/').hits, []);
    });

    it('score; flat 1 for every hit; corpus order, no relevance ranking', () => {
      const results = rIdx.search('/e/').hits;   // 'e' appears in both files
      assert.deepStrictEqual(results.map(r => r.path), ['/r/a.md', '/r/b.md']);
      assert.deepStrictEqual(results.map(r => r.score), [1, 1]);
    });

    it('case; insensitive by default; opts.caseSensitive respected', () => {
      const idx = createSearchIndex({ '/b/case.md': 'Hello HELLO hello' });
      const loose = idx.search('/hello/').hits;
      assert.strictEqual(loose[0].matches[0].spans.length, 3);
      const strict = idx.search('/HELLO/', { caseSensitive: true }).hits;
      assert.strictEqual(strict[0].matches[0].spans.length, 1);
      assert.strictEqual(strict[0].matches[0].spans[0].col, 6);
    });

  });

  describe('opts', () => {

    it('useRegex; bare pattern without the slashes', () => {
      const paths = rIdx.search('d.gs', { useRegex: true }).hits.map(r => r.path);
      assert.deepStrictEqual(paths, ['/r/b.md']);
    });

    it('fields; body:false; only metadata lines scanned', () => {
      const idx = createSearchIndex({
        '/f/mixed.md': ': rel :: keyword\n'
                     + 'keyword in body',
      });
      const results = idx.search('/keyword/', { fields: { body: false } }).hits;
      assert.strictEqual(results.length, 1);
      assert.strictEqual(results[0].matches.length, 1);
      assert.strictEqual(results[0].matches[0].lineText, ': rel :: keyword');
    });

    it('maxResults; respected on the regex path', () => {
      const manyFiles: Record<string, string> = {};
      for (let i = 0; i < 5; i++) {
        manyFiles[`/m/file-${i}.md`] = 'zz content';
      }
      const idx = createSearchIndex(manyFiles);
      const results = idx.search('/zz/', { maxResults: 2 }).hits;
      assert.strictEqual(results.length, 2);
    });

  });

});
