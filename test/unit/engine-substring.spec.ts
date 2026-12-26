import assert from 'node:assert/strict';

import { createSubstringEngine } from '../../src/lib/engine-substring';
import type { Engine, EngineDoc, EngineHit, EngineRetrieveOpts } from '../../src/types';


interface RetrieveCase {
  docs: EngineDoc[];
  /** ids discarded after every doc is added */
  discard?: string[];
  query: string;
  opts?: EngineRetrieveOpts;
  expected: EngineHit[];
}

const DOCS: EngineDoc[] = [
  { id: '/a.md', filename: 'Alpha', body: 'the Garden grows', metadata: 'tag' },
  { id: '/b.md', filename: 'b', body: 'garden garden', metadata: '' },
  { id: '/c.md', filename: 'c', body: 'grows', metadata: '' },
];

describe('createSubstringEngine()', () => {

  const testRetrieve = (params: RetrieveCase) => (): void => {
    const engine: Engine = createSubstringEngine();
    for (const d of params.docs) engine.add(d);
    for (const id of params.discard ?? []) engine.discard(id);
    assert.deepStrictEqual(engine.retrieve(params.query, params.opts), params.expected);
  };

  describe('retrieve', () => {

    it('empty query; no hits', testRetrieve({ docs: DOCS, query: '', expected: [] }));

    it('whitespace-only query; no hits', testRetrieve({ docs: DOCS, query: '   ', expected: [] }));

    it('case; insensitive', testRetrieve({
      docs: DOCS,
      query: 'GARDEN',
      expected: [{ id: '/a.md', score: 1 }, { id: '/b.md', score: 1 }],
    }));

    it('score; the count of distinct terms found, highest first', testRetrieve({
      docs: DOCS,
      query: 'garden grows',
      expected: [{ id: '/a.md', score: 2 }, { id: '/b.md', score: 1 }, { id: '/c.md', score: 1 }],
    }));

    it('combineAnd; a doc must hold every term', testRetrieve({
      docs: DOCS,
      query: 'garden grows',
      opts: { combineAnd: true },
      expected: [{ id: '/a.md', score: 2 }],
    }));

    it('fields; default searches filename, body and metadata', testRetrieve({
      docs: DOCS,
      query: 'tag',
      expected: [{ id: '/a.md', score: 1 }],
    }));

    it('fields; a term outside the named fields is not found', testRetrieve({
      docs: DOCS,
      query: 'alpha',
      opts: { fields: ['body'] },
      expected: [],
    }));

    it('fields; a term inside the named fields is found', testRetrieve({
      docs: DOCS,
      query: 'alpha',
      opts: { fields: ['filename'] },
      expected: [{ id: '/a.md', score: 1 }],
    }));

    it('fields; an unknown field name reads as empty', testRetrieve({
      docs: DOCS,
      query: 'alpha',
      opts: { fields: ['nope'] },
      expected: [],
    }));

  });

  describe('add', () => {

    it('same id twice; the second doc replaces the first', testRetrieve({
      docs: [...DOCS, { id: '/a.md', filename: 'a', body: 'replaced', metadata: '' }],
      query: 'garden',
      expected: [{ id: '/b.md', score: 1 }],
    }));

  });

  describe('discard', () => {

    it('unknown id; no-op, the known docs still retrieve', testRetrieve({
      docs: DOCS,
      discard: ['/nope.md'],
      query: 'tag',
      expected: [{ id: '/a.md', score: 1 }],
    }));

  });

});
