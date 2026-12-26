import assert from 'node:assert/strict';

import * as forage from '../../src/index';


type MiniSearchEngineOpts = Parameters<typeof forage.createMiniSearchEngine>[0];

interface MiniSearchCase {
  engine?: MiniSearchEngineOpts;
  docs?: forage.EngineDoc[];
  /** applied in order after the docs are added: a doc is an add, an id a discard */
  edits?: Array<forage.EngineDoc | string>;
  query: string;
  opts?: forage.EngineRetrieveOpts;
  /** ids, best first; a BM25 score is engine-local, so only its rank is pinned */
  expected: string[];
}

interface SubstringCase {
  docs?: forage.EngineDoc[];
  /** applied in order after the docs are added: a doc is an add, an id a discard */
  edits?: Array<forage.EngineDoc | string>;
  query: string;
  opts?: forage.EngineRetrieveOpts;
  expected: forage.EngineHit[];
}

const DOCS: forage.EngineDoc[] = [
  { id: '/v/cat.md', filename: 'cat', body: 'the cat sat on the mat', metadata: ': tags :: pets' },
  { id: '/v/catalog.md', filename: 'catalog', body: 'a catalog of cats and dogs', metadata: '' },
  { id: '/v/fox.md', filename: 'fox', body: 'a quick brown fox', metadata: ': tags :: wild' },
];

/** one doc named for a word, and one that holds the word in its body */
const OWLS: forage.EngineDoc[] = [
  { id: '/v/owl.md', filename: 'owl', body: 'a bird', metadata: '' },
  { id: '/v/den.md', filename: 'den', body: 'an owl lives here', metadata: '' },
];

function load(
  engine: forage.Engine,
  docs: forage.EngineDoc[],
  edits: Array<forage.EngineDoc | string>,
): void {
  for (const doc of docs) engine.add(doc);
  for (const edit of edits) {
    if (typeof edit === 'string') engine.discard(edit);
    else engine.add(edit);
  }
}

describe('contract: an engine retrieves ranked ids for a query', () => {

  describe('createMiniSearchEngine()', () => {

    const testRetrieve = (params: MiniSearchCase) => (): void => {
      const engine: forage.Engine = forage.createMiniSearchEngine(params.engine);
      load(engine, params.docs ?? DOCS, params.edits ?? []);
      const hits: forage.EngineHit[] = engine.retrieve(params.query, params.opts);
      hits.forEach((hit: forage.EngineHit, i: number): void => {
        assert.ok(hit.score > 0, `hit ${i} score is positive`);
        if (i > 0) {
          assert.ok(hits[i - 1].score >= hit.score, `hit ${i} ranks at or below hit ${i - 1}`);
        }
      });
      assert.deepStrictEqual(hits.map((hit: forage.EngineHit): string => hit.id), params.expected);
    };

    describe('happy path', () => {

      it('declares fuzzy and prefix', () => {
        const engine: forage.Engine = forage.createMiniSearchEngine();
        assert.deepStrictEqual(engine.capabilities, { fuzzy: true, prefix: true });
      });

      it('a word finds the docs that hold it, best first', testRetrieve({
        query: 'fox',
        expected: ['/v/fox.md'],
      }));

      it('a word also finds the docs whose words it opens, by prefix', testRetrieve({
        query: 'cat',
        expected: ['/v/cat.md', '/v/catalog.md'],
      }));

      it('a typo finds a doc by fuzzy match', testRetrieve({
        query: 'brwn',
        expected: ['/v/fox.md'],
      }));

      it('any word of several finds a doc', testRetrieve({
        query: 'quick cat',
        expected: ['/v/cat.md', '/v/catalog.md', '/v/fox.md'],
      }));

      it('a filename match ranks above a body match by default', testRetrieve({
        docs: OWLS,
        query: 'owl',
        expected: ['/v/owl.md', '/v/den.md'],
      }));

      it('a discarded doc is no longer found', testRetrieve({
        edits: ['/v/fox.md'],
        query: 'fox',
        expected: [],
      }));

    });

    describe('edge', () => {

      it('exactTokens turns off prefix', testRetrieve({
        query: 'qui',
        opts: { exactTokens: true },
        expected: [],
      }));

      it('exactTokens turns off fuzzy, even with a query fuzzy', testRetrieve({
        query: 'brwn',
        opts: { exactTokens: true, fuzzy: 0.5 },
        expected: [],
      }));

      it('combineAnd keeps only docs with every word', testRetrieve({
        query: 'quick cat',
        opts: { combineAnd: true },
        expected: [],
      }));

      it('fields limits the search to those fields', testRetrieve({
        query: 'pets',
        opts: { fields: ['body'] },
        expected: [],
      }));

      it('a field the engine does not index finds nothing', testRetrieve({
        query: 'fox',
        opts: { fields: ['nope'] },
        expected: [],
      }));

      it('query fuzzy 0 turns off typo matching', testRetrieve({
        query: 'brwn',
        opts: { fuzzy: 0 },
        expected: [],
      }));

      it('engine fuzzy 0 turns off typo matching', testRetrieve({
        engine: { fuzzy: 0 },
        query: 'brwn',
        expected: [],
      }));

      it('query boosts reorder the hits', testRetrieve({
        docs: OWLS,
        query: 'owl',
        opts: { boosts: { filename: 0.1, body: 5 } },
        expected: ['/v/den.md', '/v/owl.md'],
      }));

      it('engine boosts reorder the hits', testRetrieve({
        engine: { boosts: { filename: 0.1, body: 5 } },
        docs: OWLS,
        query: 'owl',
        expected: ['/v/den.md', '/v/owl.md'],
      }));

      it('adding a known id again finds the new text', testRetrieve({
        edits: [{ id: '/v/cat.md', filename: 'cat', body: 'a zebra', metadata: '' }],
        query: 'zebra',
        expected: ['/v/cat.md'],
      }));

      it('adding a known id again drops the old text', testRetrieve({
        edits: [{ id: '/v/cat.md', filename: 'cat', body: 'a zebra', metadata: '' }],
        query: 'pets',
        expected: [],
      }));

      it('discarding an id it never held changes nothing', testRetrieve({
        edits: ['/v/none.md'],
        query: 'fox',
        expected: ['/v/fox.md'],
      }));

      it('discarding an id twice changes nothing more', testRetrieve({
        edits: ['/v/fox.md', '/v/fox.md'],
        query: 'brown',
        expected: [],
      }));

      it('an empty query finds nothing', testRetrieve({
        query: '',
        expected: [],
      }));

      it('an empty engine finds nothing', testRetrieve({
        docs: [],
        query: 'fox',
        expected: [],
      }));

    });

  });

  describe('createSubstringEngine()', () => {

    const testRetrieve = (params: SubstringCase) => (): void => {
      const engine: forage.Engine = forage.createSubstringEngine();
      load(engine, params.docs ?? DOCS, params.edits ?? []);
      assert.deepStrictEqual(engine.retrieve(params.query, params.opts), params.expected);
    };

    describe('happy path', () => {

      it('declares no fuzzy and no prefix', () => {
        const engine: forage.Engine = forage.createSubstringEngine();
        assert.deepStrictEqual(engine.capabilities, { fuzzy: false, prefix: false });
      });

      it('a word finds the docs that hold it', testRetrieve({
        query: 'fox',
        expected: [{ id: '/v/fox.md', score: 1 }],
      }));

      it('several words score each doc by the words it holds, best first', testRetrieve({
        query: 'quick fox cat',
        expected: [
          { id: '/v/fox.md', score: 2 },
          { id: '/v/cat.md', score: 1 },
          { id: '/v/catalog.md', score: 1 },
        ],
      }));

      it('a discarded doc is no longer found', testRetrieve({
        edits: ['/v/fox.md'],
        query: 'fox',
        expected: [],
      }));

    });

    describe('edge', () => {

      it('a word inside a longer word is found', testRetrieve({
        query: 'talo',
        expected: [{ id: '/v/catalog.md', score: 1 }],
      }));

      it('case-blind: an upper case word finds the lower case text', testRetrieve({
        query: 'FOX',
        expected: [{ id: '/v/fox.md', score: 1 }],
      }));

      it('a typo finds nothing', testRetrieve({
        query: 'brwn',
        expected: [],
      }));

      it('combineAnd keeps only docs with every word', testRetrieve({
        query: 'quick fox cat',
        opts: { combineAnd: true },
        expected: [],
      }));

      it('fields limits the search to those fields', testRetrieve({
        query: 'pets',
        opts: { fields: ['body'] },
        expected: [],
      }));

      it('a field the doc does not have reads as empty', testRetrieve({
        query: 'fox',
        opts: { fields: ['nope'] },
        expected: [],
      }));

      it('exactTokens, fuzzy and boosts change nothing', testRetrieve({
        query: 'talo',
        opts: { exactTokens: true, fuzzy: 0.5, boosts: { filename: 10 } },
        expected: [{ id: '/v/catalog.md', score: 1 }],
      }));

      it('adding a known id again finds the new text', testRetrieve({
        edits: [{ id: '/v/cat.md', filename: 'cat', body: 'a zebra', metadata: '' }],
        query: 'zebra',
        expected: [{ id: '/v/cat.md', score: 1 }],
      }));

      it('adding a known id again drops the old text', testRetrieve({
        edits: [{ id: '/v/cat.md', filename: 'cat', body: 'a zebra', metadata: '' }],
        query: 'pets',
        expected: [],
      }));

      it('discarding an id it never held changes nothing', testRetrieve({
        edits: ['/v/none.md'],
        query: 'fox',
        expected: [{ id: '/v/fox.md', score: 1 }],
      }));

      it('an empty query finds nothing', testRetrieve({
        query: '',
        expected: [],
      }));

      it('a whitespace query finds nothing', testRetrieve({
        query: '   ',
        expected: [],
      }));

    });

  });

});
