import assert from 'node:assert/strict';

import * as forage from '../../src/index';


/**
 * a BM25 score is engine-local, so the contract holds it to "positive, highest first" by
 * writing RANKED in its place; every other score (regex, substring engine, fusion) is exact
 */
const RANKED: string = 'ranked';

interface ExpectedHit {
  path: string;
  filename: string;
  matches: forage.SearchMatch[];
  score: number | string;
}

interface ExpectedEnvelope {
  hits: ExpectedHit[];
  errors: string[];
}

interface SearchCase {
  files?: Record<string, string>;
  index?: forage.SearchIndexOpts;
  /** applied in order after the index is created: [path, content] is an update, a path a remove */
  edits?: Array<[string, string] | string>;
  query: string;
  opts?: forage.SearchQueryOpts;
  expected: ExpectedEnvelope;
}

interface EngineFailCase {
  files: Record<string, string>;
  /** the engine method that throws */
  fails: 'add' | 'discard' | 'retrieve';
  /** what runs against the index once it is created */
  act: (idx: forage.SearchIndex) => void;
}

const FILES: Record<string, string> = {
  '/v/garden.md': '# Digital Garden\n'
                + '\n'
                + 'A digital garden is a collection of notes.\n'
                + 'Gardens grow over time.',
  '/v/cat.md': ': tags :: pets\n'
             + '\n'
             + 'the cat sat on the mat',
  '/v/sub.md': 'concatenate the scattered catalog',
  '/v/bracket.md': 'an open [bracket here',
};

/** one file named for a word, and one that holds the word three times in its body */
const OWLS: Record<string, string> = {
  '/v/owl.md': 'an owl',
  '/v/den.md': 'owl and owl and owl',
};

const NOTHING: ExpectedEnvelope = { hits: [], errors: [] };

/** the whole envelope, with each RANKED score checked and swapped for the marker */
function answer(
  idx: forage.SearchIndex,
  query: string,
  opts: forage.SearchQueryOpts | undefined,
  expected: ExpectedEnvelope,
): ExpectedEnvelope {
  const r: forage.SearchEnvelope = idx.search(query, opts);
  const hits: ExpectedHit[] = r.hits.map((h: forage.SearchResult, i: number): ExpectedHit => {
    if (expected.hits[i]?.score !== RANKED) return h;
    assert.ok(h.score > 0, `hit ${i} score is positive`);
    if (i > 0) assert.ok(r.hits[i - 1].score >= h.score, `hit ${i} ranks at or below hit ${i - 1}`);
    return { ...h, score: RANKED };
  });
  return { hits, errors: r.errors };
}

// expected match rows stay whole
/* eslint-disable @stylistic/max-len */
describe('contract: search answers { hits, errors } over a vault', () => {

  const testSearch = (params: SearchCase) => (): void => {
    const files: Record<string, string> = { ...(params.files ?? FILES) };
    const idx: forage.SearchIndex = forage.createSearchIndex(files, params.index);
    for (const edit of params.edits ?? []) {
      if (typeof edit === 'string') idx.remove(edit);
      else idx.update(edit[0], edit[1]);
    }
    const actual: ExpectedEnvelope = answer(idx, params.query, params.opts, params.expected);
    assert.deepStrictEqual(actual, params.expected);
  };

  // a real engine with one method swapped for one that throws
  const testEngineFail = (params: EngineFailCase) => (): void => {
    const engine: forage.Engine = {
      ...forage.createSubstringEngine(),
      [params.fails]: (): never => { throw new Error('engine down'); },
    };
    assert.throws(
      () => params.act(forage.createSearchIndex(params.files, { engine })),
      { name: 'Error', message: 'engine down' },
    );
  };

  describe('happy path', () => {

    it('a word finds every line holding it, case-blind, as substring spans', testSearch({
      query: 'garden',
      expected: {
        hits: [{
          path: '/v/garden.md',
          filename: 'garden.md',
          matches: [
            { line: 0, lineText: '# Digital Garden', spans: [{ col: 10, length: 6 }] },
            { line: 2, lineText: 'A digital garden is a collection of notes.', spans: [{ col: 10, length: 6 }] },
            { line: 3, lineText: 'Gardens grow over time.', spans: [{ col: 0, length: 6 }] },
          ],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('a word start finds the files whose words it opens, by prefix', testSearch({
      query: 'cat',
      expected: {
        hits: [
          {
            path: '/v/cat.md',
            filename: 'cat.md',
            matches: [{ line: 2, lineText: 'the cat sat on the mat', spans: [{ col: 4, length: 3 }] }],
            score: RANKED,
          },
          {
            path: '/v/sub.md',
            filename: 'sub.md',
            matches: [{
              line: 0,
              lineText: 'concatenate the scattered catalog',
              spans: [{ col: 3, length: 3 }, { col: 17, length: 3 }, { col: 26, length: 3 }],
            }],
            score: RANKED,
          },
        ],
        errors: [],
      },
    }));

    it('a quoted word matches the whole word only', testSearch({
      query: '"cat"',
      expected: {
        hits: [{
          path: '/v/cat.md',
          filename: 'cat.md',
          matches: [{ line: 2, lineText: 'the cat sat on the mat', spans: [{ col: 4, length: 3 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('a space-padded word matches the whole word only', testSearch({
      query: ' cat ',
      expected: {
        hits: [{
          path: '/v/cat.md',
          filename: 'cat.md',
          matches: [{ line: 2, lineText: 'the cat sat on the mat', spans: [{ col: 4, length: 3 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('wholeWord matches the whole word only', testSearch({
      query: 'cat',
      opts: { wholeWord: true },
      expected: {
        hits: [{
          path: '/v/cat.md',
          filename: 'cat.md',
          matches: [{ line: 2, lineText: 'the cat sat on the mat', spans: [{ col: 4, length: 3 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('a quoted phrase matches the adjacent words as one span', testSearch({
      query: '"digital garden"',
      expected: {
        hits: [{
          path: '/v/garden.md',
          filename: 'garden.md',
          matches: [
            { line: 0, lineText: '# Digital Garden', spans: [{ col: 2, length: 14 }] },
            { line: 2, lineText: 'A digital garden is a collection of notes.', spans: [{ col: 2, length: 14 }] },
          ],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('unquoted words match each as a whole word, all in one file', testSearch({
      query: 'digital notes',
      expected: {
        hits: [{
          path: '/v/garden.md',
          filename: 'garden.md',
          matches: [
            { line: 0, lineText: '# Digital Garden', spans: [{ col: 2, length: 7 }] },
            { line: 2, lineText: 'A digital garden is a collection of notes.', spans: [{ col: 2, length: 7 }, { col: 36, length: 5 }] },
          ],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('caseSensitive keeps only the spans in the query\'s case', testSearch({
      query: 'Garden',
      opts: { caseSensitive: true },
      expected: {
        hits: [{
          path: '/v/garden.md',
          filename: 'garden.md',
          matches: [
            { line: 0, lineText: '# Digital Garden', spans: [{ col: 10, length: 6 }] },
            { line: 3, lineText: 'Gardens grow over time.', spans: [{ col: 0, length: 6 }] },
          ],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('a metadata value is found on its attribute line', testSearch({
      query: 'pets',
      expected: {
        hits: [{
          path: '/v/cat.md',
          filename: 'cat.md',
          matches: [{ line: 0, lineText: ': tags :: pets', spans: [{ col: 10, length: 4 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('body lines come before yaml frontmatter lines in a file\'s matches', testSearch({
      files: {
        '/v/fox.md': '---\n'
                   + 'title: fox\n'
                   + '---\n'
                   + 'the fox',
      },
      query: 'fox',
      expected: {
        hits: [{
          path: '/v/fox.md',
          filename: 'fox.md',
          matches: [
            { line: 3, lineText: 'the fox', spans: [{ col: 4, length: 3 }] },
            { line: 1, lineText: 'title: fox', spans: [{ col: 7, length: 3 }] },
          ],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('/pattern/ runs regex: every match spanned, score 1, corpus order', testSearch({
      query: '/c.t/',
      expected: {
        hits: [
          {
            path: '/v/cat.md',
            filename: 'cat.md',
            matches: [{ line: 2, lineText: 'the cat sat on the mat', spans: [{ col: 4, length: 3 }] }],
            score: 1,
          },
          {
            path: '/v/sub.md',
            filename: 'sub.md',
            matches: [{
              line: 0,
              lineText: 'concatenate the scattered catalog',
              spans: [{ col: 3, length: 3 }, { col: 17, length: 3 }, { col: 26, length: 3 }],
            }],
            score: 1,
          },
        ],
        errors: [],
      },
    }));

    it('useRegex runs the bare query as a pattern', testSearch({
      query: 'c.t',
      opts: { useRegex: true },
      expected: {
        hits: [
          {
            path: '/v/cat.md',
            filename: 'cat.md',
            matches: [{ line: 2, lineText: 'the cat sat on the mat', spans: [{ col: 4, length: 3 }] }],
            score: 1,
          },
          {
            path: '/v/sub.md',
            filename: 'sub.md',
            matches: [{
              line: 0,
              lineText: 'concatenate the scattered catalog',
              spans: [{ col: 3, length: 3 }, { col: 17, length: 3 }, { col: 26, length: 3 }],
            }],
            score: 1,
          },
        ],
        errors: [],
      },
    }));

    it('tiers: [regex] runs the bare query as a pattern', testSearch({
      query: 'c.t',
      opts: { tiers: ['regex'] },
      expected: {
        hits: [
          {
            path: '/v/cat.md',
            filename: 'cat.md',
            matches: [{ line: 2, lineText: 'the cat sat on the mat', spans: [{ col: 4, length: 3 }] }],
            score: 1,
          },
          {
            path: '/v/sub.md',
            filename: 'sub.md',
            matches: [{
              line: 0,
              lineText: 'concatenate the scattered catalog',
              spans: [{ col: 3, length: 3 }, { col: 17, length: 3 }, { col: 26, length: 3 }],
            }],
            score: 1,
          },
        ],
        errors: [],
      },
    }));

    it('tiers: [exact] retrieves whole words only, so a longer word that opens the same is not found', testSearch({
      query: 'cat',
      opts: { tiers: ['exact'] },
      expected: {
        hits: [{
          path: '/v/cat.md',
          filename: 'cat.md',
          matches: [{ line: 2, lineText: 'the cat sat on the mat', spans: [{ col: 4, length: 3 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('more than one tier fuses by rank: each hit scores the sum of 1 / (60 + rank)', testSearch({
      query: 'cat',
      opts: { tiers: ['fuzzy', 'regex'] },
      expected: {
        hits: [
          {
            path: '/v/cat.md',
            filename: 'cat.md',
            matches: [{ line: 2, lineText: 'the cat sat on the mat', spans: [{ col: 4, length: 3 }] }],
            score: 1 / 61 + 1 / 61,
          },
          {
            path: '/v/sub.md',
            filename: 'sub.md',
            matches: [{
              line: 0,
              lineText: 'concatenate the scattered catalog',
              spans: [{ col: 3, length: 3 }, { col: 17, length: 3 }, { col: 26, length: 3 }],
            }],
            score: 1 / 62 + 1 / 62,
          },
        ],
        errors: [],
      },
    }));

    it('a filename match ranks above body matches by default', testSearch({
      files: OWLS,
      query: 'owl',
      expected: {
        hits: [
          {
            path: '/v/owl.md',
            filename: 'owl.md',
            matches: [{ line: 0, lineText: 'an owl', spans: [{ col: 3, length: 3 }] }],
            score: RANKED,
          },
          {
            path: '/v/den.md',
            filename: 'den.md',
            matches: [{
              line: 0,
              lineText: 'owl and owl and owl',
              spans: [{ col: 0, length: 3 }, { col: 8, length: 3 }, { col: 16, length: 3 }],
            }],
            score: RANKED,
          },
        ],
        errors: [],
      },
    }));

    it('index boosts reorder the hits', testSearch({
      files: OWLS,
      index: { boosts: { filename: 0.1, body: 5 } },
      query: 'owl',
      expected: {
        hits: [
          {
            path: '/v/den.md',
            filename: 'den.md',
            matches: [{
              line: 0,
              lineText: 'owl and owl and owl',
              spans: [{ col: 0, length: 3 }, { col: 8, length: 3 }, { col: 16, length: 3 }],
            }],
            score: RANKED,
          },
          {
            path: '/v/owl.md',
            filename: 'owl.md',
            matches: [{ line: 0, lineText: 'an owl', spans: [{ col: 3, length: 3 }] }],
            score: RANKED,
          },
        ],
        errors: [],
      },
    }));

    it('query boosts reorder the hits', testSearch({
      files: OWLS,
      query: 'owl',
      opts: { boosts: { filename: 0.1, body: 5 } },
      expected: {
        hits: [
          {
            path: '/v/den.md',
            filename: 'den.md',
            matches: [{
              line: 0,
              lineText: 'owl and owl and owl',
              spans: [{ col: 0, length: 3 }, { col: 8, length: 3 }, { col: 16, length: 3 }],
            }],
            score: RANKED,
          },
          {
            path: '/v/owl.md',
            filename: 'owl.md',
            matches: [{ line: 0, lineText: 'an owl', spans: [{ col: 3, length: 3 }] }],
            score: RANKED,
          },
        ],
        errors: [],
      },
    }));

    it('the substring engine answers the same hits, scored by terms found', testSearch({
      index: { engine: forage.createSubstringEngine() },
      query: 'garden',
      expected: {
        hits: [{
          path: '/v/garden.md',
          filename: 'garden.md',
          matches: [
            { line: 0, lineText: '# Digital Garden', spans: [{ col: 10, length: 6 }] },
            { line: 2, lineText: 'A digital garden is a collection of notes.', spans: [{ col: 10, length: 6 }] },
            { line: 3, lineText: 'Gardens grow over time.', spans: [{ col: 0, length: 6 }] },
          ],
          score: 1,
        }],
        errors: [],
      },
    }));

    it('update lands the new text', testSearch({
      edits: [['/v/cat.md', 'a dog now']],
      query: 'dog',
      expected: {
        hits: [{
          path: '/v/cat.md',
          filename: 'cat.md',
          matches: [{ line: 0, lineText: 'a dog now', spans: [{ col: 2, length: 3 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('update drops the old text', testSearch({ edits: [['/v/cat.md', 'a dog now']], query: 'pets', expected: NOTHING }));

    it('a removed file is no longer found', testSearch({ edits: ['/v/cat.md'], query: 'pets', expected: NOTHING }));

    it('with a hosted corpus, spans read the host\'s text, not a copy', testSearch({
      files: { '/v/cat.md': 'a cat' },
      index: { corpus: (): Record<string, string> => ({ '/v/cat.md': 'the cat' }) },
      query: 'cat',
      expected: {
        hits: [{
          path: '/v/cat.md',
          filename: 'cat.md',
          matches: [{ line: 0, lineText: 'the cat', spans: [{ col: 4, length: 3 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('with a hosted corpus, update and remove never write the host\'s record', () => {
      const host: Record<string, string> = { '/v/cat.md': 'a cat', '/v/dog.md': 'a dog' };
      const idx: forage.SearchIndex = forage.createSearchIndex({ ...host }, { corpus: () => host });
      idx.update('/v/cat.md', 'a lion');
      idx.update('/v/owl.md', 'an owl');
      idx.remove('/v/dog.md');
      assert.deepStrictEqual(host, { '/v/cat.md': 'a cat', '/v/dog.md': 'a dog' });
    });

  });

  describe('edge', () => {

    it('an empty query answers nothing and reports nothing', testSearch({ query: '', expected: NOTHING }));

    it('a whitespace query answers nothing and reports nothing', testSearch({ query: '   ', expected: NOTHING }));

    it('a quoted blank answers nothing and reports nothing', testSearch({ query: '" "', expected: NOTHING }));

    it('an empty vault answers nothing', testSearch({ files: {}, query: 'garden', expected: NOTHING }));

    it('a typo with no literal match to highlight is dropped', testSearch({ query: 'gardn', expected: NOTHING }));

    it('a typo finds a file by its filename in a filename-only search', testSearch({
      query: 'gardn',
      opts: { fields: { filename: true, body: false, metadata: false } },
      expected: {
        hits: [{ path: '/v/garden.md', filename: 'garden.md', matches: [], score: RANKED }],
        errors: [],
      },
    }));

    it('index fuzzy 0 turns off typo matching', testSearch({
      index: { fuzzy: 0 },
      query: 'gardn',
      opts: { fields: { filename: true, body: false, metadata: false } },
      expected: NOTHING,
    }));

    it('query fuzzy 0 turns off typo matching', testSearch({
      query: 'gardn',
      opts: { fuzzy: 0, fields: { filename: true, body: false, metadata: false } },
      expected: NOTHING,
    }));

    it('on the substring engine a typo finds nothing, even filename-only', testSearch({
      index: { engine: forage.createSubstringEngine() },
      query: 'gardn',
      opts: { fields: { filename: true, body: false, metadata: false } },
      expected: NOTHING,
    }));

    it('caseSensitive retrieves whole words only, so a word start finds nothing', testSearch({
      query: 'Gard',
      opts: { caseSensitive: true },
      expected: NOTHING,
    }));

    it('wholeWord matches a non-ascii word as a whole word only', testSearch({
      files: { '/v/cafe.md': 'at the café', '/v/cafes.md': 'the cafés' },
      query: 'café',
      opts: { wholeWord: true },
      expected: {
        hits: [{
          path: '/v/cafe.md',
          filename: 'cafe.md',
          matches: [{ line: 0, lineText: 'at the café', spans: [{ col: 7, length: 4 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('unquoted non-ascii words match each as a whole word, case-blind, all in one file', testSearch({
      files: { '/v/trip.md': 'the café in Zürich' },
      query: 'café zürich',
      expected: {
        hits: [{
          path: '/v/trip.md',
          filename: 'trip.md',
          matches: [{ line: 0, lineText: 'the café in Zürich', spans: [{ col: 4, length: 4 }, { col: 12, length: 6 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('a space-padded cjk word set off by cjk punctuation matches the whole word only', testSearch({
      files: { '/v/trip.md': '行く。東京、大阪', '/v/metro.md': '東京都' },
      query: ' 東京 ',
      expected: {
        hits: [{
          path: '/v/trip.md',
          filename: 'trip.md',
          matches: [{ line: 0, lineText: '行く。東京、大阪', spans: [{ col: 3, length: 2 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('wholeWord matches a word ending in punctuation when nothing is glued to it', testSearch({
      files: { '/v/lang.md': 'learn c++ now' },
      query: 'c++',
      opts: { wholeWord: true },
      expected: {
        hits: [{
          path: '/v/lang.md',
          filename: 'lang.md',
          matches: [{ line: 0, lineText: 'learn c++ now', spans: [{ col: 6, length: 3 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('wholeWord finds a whole word that starts inside a glued match', testSearch({
      files: { '/v/ab.md': 'xab-ab-ab' },
      query: 'ab-ab',
      opts: { wholeWord: true },
      expected: {
        hits: [{
          path: '/v/ab.md',
          filename: 'ab.md',
          matches: [{ line: 0, lineText: 'xab-ab-ab', spans: [{ col: 4, length: 5 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('a zero-width pattern answers nothing and does not hang', testSearch({ query: '/q*/', expected: NOTHING }));

    it('a /pattern/ at the length cap runs', testSearch({
      files: { '/l.md': 'a'.repeat(512) },
      query: '/' + 'a'.repeat(512) + '/',
      expected: {
        hits: [{
          path: '/l.md',
          filename: 'l.md',
          matches: [{ line: 0, lineText: 'a'.repeat(512), spans: [{ col: 0, length: 512 }] }],
          score: 1,
        }],
        errors: [],
      },
    }));

    it('every field off answers nothing', testSearch({
      query: 'garden',
      opts: { fields: { filename: false, body: false, metadata: false } },
      expected: NOTHING,
    }));

    it('a filename-only search answers the file with no line matches', testSearch({
      query: 'garden',
      opts: { fields: { filename: true, body: false, metadata: false } },
      expected: {
        hits: [{ path: '/v/garden.md', filename: 'garden.md', matches: [], score: RANKED }],
        errors: [],
      },
    }));

    it('metadata off: a word only in metadata is not found', testSearch({
      query: 'pets',
      opts: { fields: { metadata: false } },
      expected: NOTHING,
    }));

    it('body off: a word only in the body is not found', testSearch({
      query: 'mat',
      opts: { fields: { body: false } },
      expected: NOTHING,
    }));

    it('an unspaced `:key::value` line is body, so it comes before the spaced caml line', testSearch({
      files: {
        '/v/k.md': ': a :: x\n'
                 + ':b::x',
      },
      query: 'x',
      expected: {
        hits: [{
          path: '/v/k.md',
          filename: 'k.md',
          matches: [
            { line: 1, lineText: ':b::x', spans: [{ col: 4, length: 1 }] },
            { line: 0, lineText: ': a :: x', spans: [{ col: 7, length: 1 }] },
          ],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('a --- past the first line is body, not frontmatter', testSearch({
      files: {
        '/v/r.md': 'top\n'
                 + '---\n'
                 + 'fox\n'
                 + '---',
      },
      query: 'fox',
      expected: {
        hits: [{
          path: '/v/r.md',
          filename: 'r.md',
          matches: [{ line: 2, lineText: 'fox', spans: [{ col: 0, length: 3 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('an unclosed frontmatter fence is ordinary note text: a body search finds the term below it', testSearch({
      files: {
        '/v/u.md': '---\n'
                 + 'the fox',
      },
      query: 'fox',
      opts: { fields: { metadata: false } },
      expected: {
        hits: [{
          path: '/v/u.md',
          filename: 'u.md',
          matches: [{ line: 1, lineText: 'the fox', spans: [{ col: 4, length: 3 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('a `----` on line 0 is no fence: a body search finds the term below it', testSearch({
      files: {
        '/v/d.md': '----\n'
                 + 'the fox',
      },
      query: 'fox',
      opts: { fields: { metadata: false } },
      expected: {
        hits: [{
          path: '/v/d.md',
          filename: 'd.md',
          matches: [{ line: 1, lineText: 'the fox', spans: [{ col: 4, length: 3 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('update of a path the index never held adds the file', testSearch({
      edits: [['/v/new.md', 'a heron']],
      query: 'heron',
      expected: {
        hits: [{
          path: '/v/new.md',
          filename: 'new.md',
          matches: [{ line: 0, lineText: 'a heron', spans: [{ col: 2, length: 5 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('remove of a path the index never held changes nothing', testSearch({
      edits: ['/v/none.md'],
      query: 'pets',
      expected: {
        hits: [{
          path: '/v/cat.md',
          filename: 'cat.md',
          matches: [{ line: 0, lineText: ': tags :: pets', spans: [{ col: 10, length: 4 }] }],
          score: RANKED,
        }],
        errors: [],
      },
    }));

    it('with a hosted corpus, a file the host dropped without remove is skipped', testSearch({
      files: { '/v/cat.md': 'a cat' },
      index: { corpus: (): Record<string, string> => ({}) },
      query: 'cat',
      expected: NOTHING,
    }));

    it('maxResults caps the hits', testSearch({
      query: '/c.t/',
      opts: { maxResults: 1 },
      expected: {
        hits: [{
          path: '/v/cat.md',
          filename: 'cat.md',
          matches: [{ line: 2, lineText: 'the cat sat on the mat', spans: [{ col: 4, length: 3 }] }],
          score: 1,
        }],
        errors: [],
      },
    }));

    it('maxResults 0 answers no hits from the regex tier', testSearch({
      query: '/c.t/',
      opts: { maxResults: 0 },
      expected: NOTHING,
    }));

    it('maxResults 0 answers no hits from the fuzzy tier', testSearch({
      query: 'cat',
      opts: { maxResults: 0 },
      expected: NOTHING,
    }));

    it('index maxResults 0 answers no hits', testSearch({
      index: { maxResults: 0 },
      query: 'cat',
      expected: NOTHING,
    }));

    it('maxMatchesPerFile caps the matching lines per file', testSearch({
      index: { maxMatchesPerFile: 2 },
      query: 'garden',
      expected: {
        hits: [{
          path: '/v/garden.md',
          filename: 'garden.md',
          matches: [
            { line: 0, lineText: '# Digital Garden', spans: [{ col: 10, length: 6 }] },
            { line: 2, lineText: 'A digital garden is a collection of notes.', spans: [{ col: 10, length: 6 }] },
          ],
          score: RANKED,
        }],
        errors: [],
      },
    }));

  });

  describe('error', () => {

    it('an invalid /pattern/ answers no hits and the reason', testSearch({
      query: '/[x/',
      expected: { hits: [], errors: ['invalid regex: Invalid regular expression: /[x/: Unterminated character class'] },
    }));

    it('a /pattern/ past the length cap answers no hits and the reason', testSearch({
      query: '/' + 'a'.repeat(513) + '/',
      expected: { hits: [], errors: ['pattern too long (513 > 512): refusing to run it'] },
    }));

    it('an invalid pattern under useRegex answers no hits and the reason', testSearch({
      query: '[x',
      opts: { useRegex: true },
      expected: { hits: [], errors: ['invalid regex: Invalid regular expression: /[x/: Unterminated character class'] },
    }));

    it('a pattern past the length cap under useRegex answers no hits and the reason', testSearch({
      query: 'a'.repeat(513),
      opts: { useRegex: true },
      expected: { hits: [], errors: ['pattern too long (513 > 512): refusing to run it'] },
    }));

    it('a bare invalid pattern under tiers: [regex] answers no hits and the reason', testSearch({
      query: '(',
      opts: { tiers: ['regex'] },
      expected: { hits: [], errors: ['invalid regex: Invalid regular expression: /(/: Unterminated group'] },
    }));

    it('a bare pattern past the length cap under tiers: [regex] answers no hits and the reason', testSearch({
      query: 'a'.repeat(513),
      opts: { tiers: ['regex'] },
      expected: { hits: [], errors: ['pattern too long (513 > 512): refusing to run it'] },
    }));

    it('an invalid pattern under a multi-tier policy is reported beside the other tiers\' hits', testSearch({
      query: '[bracket',
      opts: { tiers: ['fuzzy', 'regex'] },
      expected: {
        hits: [{
          path: '/v/bracket.md',
          filename: 'bracket.md',
          matches: [{ line: 0, lineText: 'an open [bracket here', spans: [{ col: 8, length: 8 }] }],
          score: RANKED,
        }],
        errors: ['invalid regex: Invalid regular expression: /[bracket/: Unterminated character class'],
      },
    }));

    it('a pattern past the length cap under a multi-tier policy is reported beside the other tiers\' hits', testSearch({
      files: { '/l.md': 'z'.repeat(600) + ' zed' },
      query: 'z'.repeat(600),
      opts: { tiers: ['exact', 'regex'] },
      expected: {
        hits: [{
          path: '/l.md',
          filename: 'l.md',
          matches: [{ line: 0, lineText: 'z'.repeat(600) + ' zed', spans: [{ col: 0, length: 600 }] }],
          score: RANKED,
        }],
        errors: ['pattern too long (600 > 512): refusing to run it'],
      },
    }));

    it('a hosted corpus reader that throws surfaces the throw', () => {
      const idx: forage.SearchIndex = forage.createSearchIndex(FILES, {
        corpus: () => { throw new Error('store down'); },
      });
      assert.throws(() => idx.search('garden'), { name: 'Error', message: 'store down' });
    });

    it('an engine whose add throws fails index creation with its error', testEngineFail({
      files: { '/v/cat.md': 'a cat' },
      fails: 'add',
      act: (): void => {},
    }));

    it('an engine whose add throws surfaces the throw from update', testEngineFail({
      files: {},
      fails: 'add',
      act: (idx: forage.SearchIndex): void => idx.update('/v/cat.md', 'a cat'),
    }));

    it('an engine whose discard throws surfaces the throw from remove', testEngineFail({
      files: { '/v/cat.md': 'a cat' },
      fails: 'discard',
      act: (idx: forage.SearchIndex): void => idx.remove('/v/cat.md'),
    }));

    it('an engine whose retrieve throws surfaces the throw from search', testEngineFail({
      files: { '/v/cat.md': 'a cat' },
      fails: 'retrieve',
      act: (idx: forage.SearchIndex): void => { idx.search('cat'); },
    }));

  });

});
/* eslint-enable @stylistic/max-len */
