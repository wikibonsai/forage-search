import assert from 'node:assert/strict';

import { createSearchIndex } from '../../src/index';
import type { SearchFields } from '../../src/index';


// fuzzy tier: MiniSearch fuzzy/prefix retrieval + BM25 relevance scoring with
// field boosts (see README "search kinds").

const FILES: Record<string, string> = {
  '/vault/hello.md': '# Hello World\n'
                   + '\n'
                   + 'This is a test file.\n'
                   + 'It has multiple lines.',
  '/vault/notes/garden.md': '# Digital Garden\n'
                          + '\n'
                          + 'A digital garden is a collection of notes.\n'
                          + 'Gardens grow over time.',
  '/vault/todo.md': '# Todo\n'
                  + '\n'
                  + '- buy milk\n'
                  + '- write tests\n'
                  + '- fix bugs',
};

describe('search() -- fuzzy', () => {

  describe('retrieval (fuzzy/prefix)', () => {

    const idx = createSearchIndex(FILES);

    it('prefix; partial token retrieves; literal substring confirms', () => {
      const results = idx.search('gard').hits;
      const garden = results.find(r => r.path === '/vault/notes/garden.md')!;
      assert.notStrictEqual(garden, undefined);
      assert.ok(garden.matches.length >= 1);
      assert.strictEqual(garden.matches[0].spans[0].length, 'gard'.length);
    });

    it('multi-term; AND semantics; only files with ALL terms', () => {
      // 'milk' lives only in todo, 'garden' only in garden.md → no file has both
      assert.deepStrictEqual(idx.search('milk garden').hits.map(r => r.path).sort(), []);
      // 'digital' + 'garden' both live in garden.md
      assert.deepStrictEqual(
        idx.search('digital garden').hits.map(r => r.path).sort(),
        ['/vault/notes/garden.md'],
      );
    });

    it('multi-term; per-term spans on the same line', () => {
      const results = idx.search('hello world').hits;
      const hello = results.find(r => r.path === '/vault/hello.md')!;
      assert.strictEqual(hello.matches[0].line, 0);   // '# Hello World'
      assert.strictEqual(hello.matches[0].spans.length, 2);
    });

    it('fuzzy typo; body hits DROPPED by the literal-confirmation filter', () => {
      // 'gardn' fuzzy-retrieves garden.md, but no literal substring exists to
      // highlight; the engine deliberately drops fuzzy-only results
      assert.deepStrictEqual(idx.search('gardn').hits, []);
    });

    it(
      'fuzzy typo; filename-only fields; fuzzy retrieval visible (no line matches by design)',
      () => {
        const fields: SearchFields = { filename: true, body: false, metadata: false };
        const results = idx.search('gardn', { fields }).hits;
        assert.strictEqual(results.length, 1);
        assert.strictEqual(results[0].path, '/vault/notes/garden.md');
        assert.deepStrictEqual(results[0].matches, []);
      },
    );

    it('opts; fuzzy 0; typo retrieval off even filename-only', () => {
      const exactIdx = createSearchIndex(FILES, { fuzzy: 0 });
      const fields: SearchFields = { filename: true, body: false, metadata: false };
      const results = exactIdx.search('gardn', { fields }).hits;
      assert.deepStrictEqual(results, []);
    });

  });

  describe('scoring (bm25 + field boosts)', () => {

    it('order; results descend by score', () => {
      const idx = createSearchIndex(FILES);
      const results = idx.search('test').hits;
      for (let i = 1; i < results.length; i++) {
        assert.ok(results[i - 1].score >= results[i].score);
      }
    });

    // a fresh index over `files` ranks `first` on top for `query`; `count` pins the hit count
    const testTopHit = (
      files: Record<string, string>,
      query: string,
      first: string,
      count?: number,
    ) => (): void => {
      const results = createSearchIndex(files).search(query).hits;
      if (count !== undefined) assert.strictEqual(results.length, count);
      assert.strictEqual(results[0].path, first);
    };

    // garden.md scores higher: the query matches its filename
    it('boost; filename match > content-only match', testTopHit({
      '/vault/garden.md': '# Garden\n'
                        + '\n'
                        + 'Content about gardens.',
      '/vault/notes.md': '# Notes\n'
                       + '\n'
                       + 'This mentions garden once.',
    }, 'garden', '/vault/garden.md'));

    it('boost; more matches > fewer (all else equal)', testTopHit({
      '/vault/a.md': 'word word word word word',
      '/vault/b.md': 'word',
    }, 'word', '/vault/a.md'));

    // body-match.md has "philosophy" in body text; meta-only.md has it only in CAML attrs
    it('boost; body match > metadata-only match', testTopHit({
      '/vault/meta-only.md':
        ': title :: philosophy\n'
      + ': tags :: philosophy\n'
      + '\n'
      + '# Some Title\n'
      + '\n'
      + 'Unrelated body text.',
      '/vault/body-match.md':
        ': title :: notes\n'
      + '\n'
      + '# Philosophy\n'
      + '\n'
      + 'This discusses philosophy in depth.',
    }, 'philosophy', '/vault/body-match.md'));

    it('metadata; metadata-only match still found', testTopHit({
      '/vault/meta.md': ': title :: unicorn\n'
                      + ': tags :: rainbow\n'
                      + '\n'
                      + '# Heading\n'
                      + '\n'
                      + 'Body text here.',
    }, 'unicorn', '/vault/meta.md', 1));

    it('boost; injectable via index opts; inverted weights invert the ranking', () => {
      const files: Record<string, string> = {
        '/vault/meta-hit.md': ': tags :: zebra\n'
                            + '\n'
                            + 'Unrelated body.',
        '/vault/body-hit.md': ': tags :: none\n'
                            + '\n'
                            + 'A zebra in the body.',
      };
      // default boosts (body 2 > metadata 0.5) → body-hit first
      const defaultIdx = createSearchIndex(files);
      assert.strictEqual(defaultIdx.search('zebra').hits[0].path, '/vault/body-hit.md');
      // inverted boosts → metadata-hit first
      const invertedIdx = createSearchIndex(files, { boosts: { metadata: 10, body: 0.1 } });
      assert.strictEqual(invertedIdx.search('zebra').hits[0].path, '/vault/meta-hit.md');
    });

  });

});
