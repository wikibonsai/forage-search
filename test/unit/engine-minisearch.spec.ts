import assert from 'node:assert/strict';

import { createMiniSearchEngine } from '../../src/lib/engine-minisearch';
import type { Engine, EngineDoc, EngineRetrieveOpts } from '../../src/types';


interface RetrieveCase {
  docs: EngineDoc[];
  /** ids discarded after every doc is added */
  discard?: string[];
  query: string;
  opts?: EngineRetrieveOpts;
  /** the ranked ids */
  expected: string[];
}

function doc(id: string, filename: string, body: string): EngineDoc {
  return { id, filename, body, metadata: '' };
}

describe('createMiniSearchEngine()', () => {

  const testRetrieve = (params: RetrieveCase) => (): void => {
    const engine: Engine = createMiniSearchEngine();
    for (const d of params.docs) engine.add(d);
    for (const id of params.discard ?? []) engine.discard(id);
    const ids: string[] = engine.retrieve(params.query, params.opts).map((h) => h.id);
    assert.deepStrictEqual(ids, params.expected);
  };

  describe('add', () => {

    it('same id twice; the second doc replaces the first', testRetrieve({
      docs: [doc('/a.md', 'a', 'old words'), doc('/a.md', 'a', 'new words')],
      query: 'old',
      expected: [],
    }));

    it('same id twice; the second doc is retrieved', testRetrieve({
      docs: [doc('/a.md', 'a', 'old words'), doc('/a.md', 'a', 'new words')],
      query: 'new',
      expected: ['/a.md'],
    }));

  });

  describe('discard', () => {

    it('unknown id; no-op, the known docs still retrieve', testRetrieve({
      docs: [doc('/a.md', 'a', 'garden words')],
      discard: ['/nope.md'],
      query: 'garden',
      expected: ['/a.md'],
    }));

  });

  describe('retrieve', () => {

    const DOCS: EngineDoc[] = [
      doc('/name.md', 'garden', 'x'),
      doc('/body.md', 'c', 'garden garden garden'),
      doc('/other.md', 'o', 'other words'),
    ];

    it('prefix; a partial token retrieves', testRetrieve({
      docs: DOCS,
      query: 'gard',
      expected: ['/name.md', '/body.md'],
    }));

    it('exactTokens; a partial token does not retrieve', testRetrieve({
      docs: DOCS,
      query: 'gard',
      opts: { exactTokens: true },
      expected: [],
    }));

    it('exactTokens; wins over a per-query fuzzy', testRetrieve({
      docs: DOCS,
      query: 'gardn',
      opts: { exactTokens: true, fuzzy: 0.5 },
      expected: [],
    }));

    it('combineAnd; a doc must hold every term', testRetrieve({
      docs: DOCS,
      query: 'garden words',
      opts: { combineAnd: true },
      expected: [],
    }));

    it('combineAnd off; any term qualifies a doc', testRetrieve({
      docs: DOCS,
      query: 'garden words',
      expected: ['/name.md', '/body.md', '/other.md'],
    }));

    it('fields; only the named fields are searched', testRetrieve({
      docs: DOCS,
      query: 'garden',
      opts: { fields: ['filename'] },
      expected: ['/name.md'],
    }));

    it(
      'boosts; a per-query filename boost ranks the filename hit first (unset fields weigh 1)',
      testRetrieve({
        docs: DOCS,
        query: 'garden',
        opts: { boosts: { filename: 50 } },
        expected: ['/name.md', '/body.md'],
      }),
    );

    it(
      'boosts; a per-query body boost ranks the body hit first (unset fields weigh 1)',
      testRetrieve({
        docs: DOCS,
        query: 'garden',
        opts: { boosts: { body: 50 } },
        expected: ['/body.md', '/name.md'],
      }),
    );

  });

});
