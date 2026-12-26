// engine-port conformance: the same slice runs against every adapter, and the index must
// answer equivalently through each, degrading only where a capability is absent
import assert from 'node:assert/strict';

import { createMiniSearchEngine, createSubstringEngine, createSearchIndex } from '../../src/index';
import type { Engine } from '../../src/index';

const FILES: Record<string, string> = {
  '/vault/hello.md': '# Hello World\n'
                   + '\n'
                   + 'This is a test file.\n'
                   + 'It has multiple lines.',
  '/vault/garden.md': '# Digital Garden\n'
                    + '\n'
                    + 'A digital garden is a collection of notes.\n',
};
/** a file outside FILES, landed through `update` */
const NEW_FILE: [string, string] = ['/vault/new.md', 'a fresh garden sprouts'];

/** the adapter from `make` declares `fuzzy` among its capabilities */
const testCapabilities = (make: () => Engine, fuzzy: boolean) => (): void => {
  const engine: Engine = make();
  assert.strictEqual(engine.capabilities.fuzzy, fuzzy);
};

/** the adapter from `make` answers one ranked id for a term present in the corpus */
const testRetrieve = (make: () => Engine) => (): void => {
  const engine: Engine = make();
  engine.add({ id: '/a.md', filename: 'a', body: 'the garden grows', metadata: '' });
  engine.add({ id: '/b.md', filename: 'b', body: 'nothing here', metadata: '' });
  const hits = engine.retrieve('garden');
  assert.strictEqual(hits.length, 1);
  assert.strictEqual(hits[0].id, '/a.md');
  assert.ok(hits[0].score > 0);
};

/** the adapter from `make` no longer retrieves a discarded doc */
const testDiscard = (make: () => Engine) => (): void => {
  const engine: Engine = make();
  engine.add({ id: '/a.md', filename: 'a', body: 'the garden grows', metadata: '' });
  engine.discard('/a.md');
  assert.deepStrictEqual(engine.retrieve('garden'), []);
};

/**
 * the index over the adapter from `make` answers `query` with ONE hit at `path`, spans extracted
 * forage-side; `update` lands first when given
 */
const testOneHit = (
  make: () => Engine,
  query: string,
  path: string,
  update?: [string, string],
) => (): void => {
  const idx = createSearchIndex(FILES, { engine: make() });
  if (update) idx.update(update[0], update[1]);
  const r = idx.search(query);
  assert.strictEqual(r.hits.length, 1);
  assert.strictEqual(r.hits[0].path, path);
};

const testSpans = (make: () => Engine, query: string, path: string) => (): void => {
  testOneHit(make, query, path)();
  const r = createSearchIndex(FILES, { engine: make() }).search(query);
  assert.ok(r.hits[0].matches.length > 0, 'spans extracted forage-side');
};

describe('engine conformance -- minisearch', () => {

  it('declares its capabilities', testCapabilities(createMiniSearchEngine, true));

  it('retrieve answers ranked ids for a term present in the corpus',
    testRetrieve(createMiniSearchEngine));

  it('discard removes a doc from retrieval', testDiscard(createMiniSearchEngine));

  it('the index answers literal substring hits through this adapter',
    testSpans(createMiniSearchEngine, 'digital garden', '/vault/garden.md'));

  it('the index answers whole-word hits through this adapter ("quoted")',
    testOneHit(createMiniSearchEngine, '"garden"', '/vault/garden.md'));

  it('update() lands new content in retrieval through this adapter',
    testOneHit(createMiniSearchEngine, 'sprouts', '/vault/new.md', NEW_FILE));

});

describe('engine conformance -- substring', () => {

  it('declares its capabilities', testCapabilities(createSubstringEngine, false));

  it('retrieve answers ranked ids for a term present in the corpus',
    testRetrieve(createSubstringEngine));

  it('discard removes a doc from retrieval', testDiscard(createSubstringEngine));

  it('the index answers literal substring hits through this adapter',
    testSpans(createSubstringEngine, 'digital garden', '/vault/garden.md'));

  it('the index answers whole-word hits through this adapter ("quoted")',
    testOneHit(createSubstringEngine, '"garden"', '/vault/garden.md'));

  it('update() lands new content in retrieval through this adapter',
    testOneHit(createSubstringEngine, 'sprouts', '/vault/new.md', NEW_FILE));

});

describe('engine capability degradation', () => {

  it('a fuzzy query on a no-fuzzy engine DEGRADES to exact tokens (and still answers)', () => {
    const idx = createSearchIndex(FILES, { engine: createSubstringEngine() });
    const r = idx.search('garden');
    assert.strictEqual(r.hits.length, 1, 'exact token still found');
    // 'gardn' (typo) finds nothing on the substring engine — no fuzzy to rescue it
    assert.deepStrictEqual(idx.search('gardn').hits, []);
  });

});
