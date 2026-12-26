import assert from 'node:assert/strict';

import { createSearchIndex } from '../../src/index';
import type { SearchFields, SearchIndex, SearchMatch } from '../../src/index';


const FILENAME_ONLY: SearchFields = { filename: true, body: false, metadata: false };

describe('search() -- tier opts', () => {

  describe('per-query fuzzy', () => {

    const idx: SearchIndex = createSearchIndex({ '/v/garden.md': 'notes\n' });

    const testPaths = (params: { fuzzy?: number; expected: string[] }) => (): void => {
      const opts: { fields: SearchFields; fuzzy?: number } = { fields: FILENAME_ONLY };
      if (params.fuzzy !== undefined) opts.fuzzy = params.fuzzy;
      assert.deepStrictEqual(idx.search('gardn', opts).hits.map((h) => h.path), params.expected);
    };

    it('index default; a typo retrieves the filename', testPaths({ expected: ['/v/garden.md'] }));

    it('fuzzy 0 for this query; the typo retrieves nothing', testPaths({ fuzzy: 0, expected: [] }));

  });

  describe('fusion', () => {

    // the fuzzy tier confirms only the literal 'garden?'; the regex tier matches every line
    const idx: SearchIndex = createSearchIndex({
      '/r.md': 'garden? yes\n'
             + 'garden\n'
             + 'garde',
    });

    const REGEX_MATCHES: SearchMatch[] = [
      { line: 0, lineText: 'garden? yes', spans: [{ col: 0, length: 6 }] },
      { line: 1, lineText: 'garden', spans: [{ col: 0, length: 6 }] },
      { line: 2, lineText: 'garde', spans: [{ col: 0, length: 5 }] },
    ];

    it('a file found by two tiers keeps the richer match set (the later tier richer)', () => {
      const hits = idx.search('garden?', { tiers: ['fuzzy', 'regex'] }).hits;
      assert.deepStrictEqual(hits.map((h) => h.matches), [REGEX_MATCHES]);
    });

    it('a file found by two tiers keeps the richer match set (the earlier tier richer)', () => {
      const hits = idx.search('garden?', { tiers: ['regex', 'fuzzy'] }).hits;
      assert.deepStrictEqual(hits.map((h) => h.matches), [REGEX_MATCHES]);
    });

  });

  describe('hosted corpus', () => {

    it('a file the host dropped without remove() is skipped, not answered', () => {
      const live: Record<string, string> = { '/a.md': 'alpha\n', '/b.md': 'alpha beta\n' };
      const idx: SearchIndex = createSearchIndex(live, { corpus: () => live });
      delete live['/a.md'];
      assert.deepStrictEqual(idx.search('alpha').hits.map((h) => h.path), ['/b.md']);
    });

  });

});
