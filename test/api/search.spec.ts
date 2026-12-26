import assert from 'node:assert/strict';

import { createSearchIndex } from '../../src/index';


// tier-agnostic engine concerns: index lifecycle, result shape, limits, and
// match ordering. per-tier behavior lives in search-exact / search-regex /
// search-fuzzy spec files (see README "search kinds").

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
  '/vault/empty.md': '',
};

describe('search()', () => {

  describe('index lifecycle', () => {

    let idx: ReturnType<typeof createSearchIndex>;

    beforeEach(() => {
      idx = createSearchIndex({ ...FILES });
    });

    it('create; from file map', () => {
      assert.notStrictEqual(idx, undefined);
      assert.strictEqual(typeof idx.search, 'function');
      assert.strictEqual(typeof idx.update, 'function');
    });

    it('create; from empty file map; searches return empty', () => {
      const emptyIdx = createSearchIndex({});
      const results = emptyIdx.search('anything').hits;
      assert.deepStrictEqual(results, []);
    });

    it('update; new content found', () => {
      idx.update(
        '/vault/hello.md',
        '# Goodbye World\n'
      + '\n'
      + 'Farewell.',
      );
      const results = idx.search('Farewell').hits;
      assert.strictEqual(results.length, 1);
      assert.strictEqual(results[0].path, '/vault/hello.md');
    });

    it('update; old content not found', () => {
      idx.update(
        '/vault/hello.md',
        '# Goodbye World\n'
      + '\n'
      + 'Farewell.',
      );
      // "multiple" was in the old content but not the new content or filename
      const results = idx.search('multiple').hits;
      const result = results.find(r => r.path === '/vault/hello.md');
      assert.strictEqual(result, undefined);
    });

    it('update; unknown path; adds file', () => {
      idx.update('/vault/new.md', 'brand new content');
      const results = idx.search('brand new').hits;
      assert.strictEqual(results.length, 1);
      assert.strictEqual(results[0].path, '/vault/new.md');
    });

    it('remove; content no longer found', () => {
      idx.remove('/vault/todo.md');
      const results = idx.search('milk').hits;
      assert.strictEqual(results.length, 0);
    });

    it('remove; unknown path; no-op', () => {
      assert.doesNotThrow(() => idx.remove('/vault/nonexistent.md'));
    });

    it('update; empty content; no longer searchable', () => {
      idx.update('/vault/todo.md', '');
      assert.deepStrictEqual(idx.search('milk').hits, []);
    });

  });

  describe('query', () => {

    const idx = createSearchIndex(FILES);

    // a query with nothing to search for answers no hits
    const testEmptyHits = (query: string) => (): void => {
      assert.deepStrictEqual(idx.search(query).hits, []);
    };

    it('empty; returns empty', testEmptyHits(''));

    it('whitespace-only; returns empty', testEmptyHits('   '));

    it('quoted whitespace (" "); strips to empty; returns empty', testEmptyHits('" "'));

    it('bare quote pair (""); literal, not whole-word syntax; no tokens; returns empty',
      testEmptyHits('""'));

  });

  describe('results; shape', () => {

    const idx = createSearchIndex(FILES);

    it('match; structure (line, lineText, spans[col, length])', () => {
      const results = idx.search('Hello').hits;
      assert.ok(results.length >= 1);
      const result = results.find(r => r.path === '/vault/hello.md')!;
      assert.notStrictEqual(result, undefined);
      assert.strictEqual(result.filename, 'hello.md');
      assert.ok(result.matches.length >= 1);
      const match = result.matches[0];
      assert.ok('line' in match);
      assert.ok('lineText' in match);
      assert.ok('spans' in match);
      assert.ok(match.spans.length >= 1);
      assert.ok('col' in match.spans[0]);
      assert.ok('length' in match.spans[0]);
    });

    it('match; line + col; exact positions', () => {
      const results = idx.search('multiple').hits;
      const result = results.find(r => r.path === '/vault/hello.md')!;
      assert.notStrictEqual(result, undefined);
      const match = result.matches[0];
      assert.strictEqual(match.line, 3); // 0-indexed, "It has multiple lines." is line 3
      assert.strictEqual(match.spans[0].col, 7);  // "It has " = 7 chars
      assert.strictEqual(match.spans[0].length, 'multiple'.length);
      assert.strictEqual(match.lineText, 'It has multiple lines.');
    });

    it('match; multi; multiple matching lines in one file', () => {
      const results = idx.search('garden').hits;
      const result = results.find(r => r.path === '/vault/notes/garden.md')!;
      assert.notStrictEqual(result, undefined);
      assert.ok(result.matches.length >= 3);
    });

    it('match; multi; same-line hits consolidate into one match w/ multiple spans', () => {
      const idx2 = createSearchIndex({ '/vault/multi.md': 'foo bar foo baz foo' });
      const results = idx2.search('foo').hits;
      const result = results.find(r => r.path === '/vault/multi.md')!;
      assert.notStrictEqual(result, undefined);
      // single line, so single match entry
      assert.strictEqual(result.matches.length, 1);
      // but three spans
      assert.strictEqual(result.matches[0].spans.length, 3);
    });

    it('files; no match; excluded', () => {
      const results = idx.search('milk').hits;
      assert.strictEqual(results.length, 1);
      assert.strictEqual(results[0].path, '/vault/todo.md');
    });

    it('files; empty; excluded', () => {
      const results = idx.search('something').hits;
      const empty = results.find(r => r.path === '/vault/empty.md');
      assert.strictEqual(empty, undefined);
    });

  });

  describe('results; limits', () => {

    it('maxResults; index opts', () => {
      const manyFiles: Record<string, string> = {};
      for (let i = 0; i < 200; i++) {
        manyFiles[`/vault/file-${i}.md`] = `match target content ${i}`;
      }
      const idx = createSearchIndex(manyFiles, { maxResults: 5 });
      const results = idx.search('match target').hits;
      assert.strictEqual(results.length, 5);
    });

    it('maxResults; query opts override index opts', () => {
      const manyFiles: Record<string, string> = {};
      for (let i = 0; i < 200; i++) {
        manyFiles[`/vault/file-${i}.md`] = `match target content ${i}`;
      }
      const idx = createSearchIndex(manyFiles, { maxResults: 100 });
      const results = idx.search('match target', { maxResults: 3 }).hits;
      assert.strictEqual(results.length, 3);
    });

    it('maxMatchesPerFile; counts lines, not spans', () => {
      const repeating = Array(50).fill('repeat repeat repeat').join('\n');
      const idx = createSearchIndex(
        { '/vault/repeat.md': repeating },
        { maxMatchesPerFile: 5 },
      );
      const results = idx.search('repeat').hits;
      // maxMatchesPerFile limits the number of matching lines
      assert.strictEqual(results[0].matches.length, 5);
    });

  });

  describe('fields filter', () => {

    const idx = createSearchIndex(FILES);

    it('body; off; body-only terms not found', () => {
      assert.deepStrictEqual(idx.search('multiple', { fields: { body: false } }).hits, []);
    });

    it('metadata; off; metadata-only terms not found', () => {
      const metaIdx = createSearchIndex({
        '/vault/meta.md': ': tags :: unicorn\n'
                        + '\n'
                        + 'Body text.',
      });
      assert.deepStrictEqual(metaIdx.search('unicorn', { fields: { metadata: false } }).hits, []);
    });

    it('all fields off; empty results', () => {
      const results = idx.search('garden', {
        fields: { filename: false, body: false, metadata: false },
      }).hits;
      assert.deepStrictEqual(results, []);
    });

    it('filename-only; result kept with EMPTY matches (no line extraction by design)', () => {
      const results = idx.search('garden', {
        fields: { filename: true, body: false, metadata: false },
      }).hits;
      assert.strictEqual(results.length, 1);
      assert.strictEqual(results[0].path, '/vault/notes/garden.md');
      assert.deepStrictEqual(results[0].matches, []);
    });

  });

  describe('metadata detection', () => {

    it('yaml; mid-file --- is a rule, NOT frontmatter; following lines stay body', () => {
      const content = 'intro text\n'
                    + '---\n'
                    + 'keyword here\n'
                    + ': rel :: keyword';
      const idx = createSearchIndex({ '/vault/rule.md': content });
      // if the mid-file --- opened frontmatter, 'keyword here' would be metadata
      // and excluded by metadata:false
      const results = idx.search('keyword', { fields: { metadata: false } }).hits;
      assert.strictEqual(results.length, 1);
      assert.strictEqual(results[0].matches.length, 1);
      assert.strictEqual(results[0].matches[0].lineText, 'keyword here');
    });

    it('caml; requires `: key ::` spacing; unspaced `:key::` line is body', () => {
      const content = ':k:: keyword\n'
                    + ': rel :: keyword';
      const idx = createSearchIndex({ '/vault/spacing.md': content });
      const results = idx.search('keyword').hits;
      const matches = results[0].matches;
      assert.strictEqual(matches.length, 2);
      // body-before-metadata ordering proves the classification
      assert.strictEqual(matches[0].lineText, ':k:: keyword');
      assert.strictEqual(matches[1].lineText, ': rel :: keyword');
    });

  });

  describe('results; ordering', () => {

    it('within file; body before metadata (caml attrs)', () => {
      const content = ': title :: keyword\n'
                    + '\n'
                    + '# Heading\n'
                    + '\n'
                    + 'The keyword appears in body text.';
      const idx = createSearchIndex({ '/vault/mixed.md': content });
      const results = idx.search('keyword').hits;
      assert.strictEqual(results.length, 1);
      const matches = results[0].matches;
      assert.strictEqual(matches.length, 2);
      // body match (line 4) should come before metadata match (line 0)
      assert.strictEqual(matches[0].lineText, 'The keyword appears in body text.');
      assert.strictEqual(matches[1].lineText, ': title :: keyword');
    });

    it('within file; body before metadata (yaml frontmatter)', () => {
      const content: string =
        '---\n'
      + 'title: keyword\n'
      + 'tags: test\n'
      + '---\n'
      + '\n'
      + '# Heading\n'
      + '\n'
      + 'Body with keyword here.';
      const idx = createSearchIndex({ '/vault/yaml.md': content });
      const results = idx.search('keyword').hits;
      assert.strictEqual(results.length, 1);
      const matches = results[0].matches;
      // body match should come before yaml frontmatter match
      assert.strictEqual(matches[0].lineText, 'Body with keyword here.');
    });

  });

});
