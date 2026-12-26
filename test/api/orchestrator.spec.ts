// the tier orchestrator: search() answers { hits, errors }; query syntax picks the tier,
// opts.tiers is the policy, and more than one tier fuses by rank (RRF)
import assert from 'node:assert/strict';

import { createMiniSearchEngine, createSearchIndex } from '../../src/index';
import type { SearchEnvelope, SearchQueryOpts } from '../../src/index';

const FILES: Record<string, string> = {
  // alpha: the exact token 'garden' — both tiers rank it
  '/vault/alpha.md': '# Alpha\n'
                   + '\n'
                   + 'the garden grows wild\n',
  // beta: 'gardens' only — invisible to the exact tier (whole tokens), fuzzy finds it
  '/vault/beta.md': '# Beta\n'
                  + '\n'
                  + 'wild gardens of forking paths\n',
  '/vault/gamma.md': '# Gamma\n'
                   + '\n'
                   + 'nothing relevant here\n',
};

describe('search() -- the envelope (loud degradation)', () => {

  const idx = createSearchIndex(FILES);

  // a refused query: no hits, exactly one error naming the refusal
  const testRefused = (
    query: string,
    opts: SearchQueryOpts | undefined,
    reason: RegExp,
  ) => (): void => {
    const r: SearchEnvelope = idx.search(query, opts);
    assert.deepStrictEqual(r.hits, []);
    assert.strictEqual(r.errors.length, 1);
    assert.match(r.errors[0], reason);
  };

  it('hits ride the envelope', () => {
    const r: SearchEnvelope = idx.search('garden');
    assert.ok(r.hits.length >= 2);
    assert.deepStrictEqual(r.errors, []);
  });

  it('an INVALID regex is an ERROR in the result — not "no matches"',
    testRefused('/[unclosed/', undefined, /invalid regex/i));

  it('an empty query answers empty hits, no error (nothing asked, nothing reported)', () => {
    const r: SearchEnvelope = idx.search('   ');
    assert.deepStrictEqual(r.hits, []);
    assert.deepStrictEqual(r.errors, []);
  });

  it('a runaway pattern is REFUSED with an error (ReDoS guard: length cap)',
    testRefused('/' + 'a'.repeat(600) + '/', undefined, /pattern too long/i));

  it('tiers: [regex] policy runs a bare query as a pattern; an invalid one is an ERROR',
    testRefused('[unclosed', { tiers: ['regex'] }, /invalid regex/i));

  it('tiers: [fuzzy, regex]; the invalid pattern is reported while the other tiers still answer',
    testRefused('[unclosed', { tiers: ['fuzzy', 'regex'] }, /invalid regex/i));

  it('tiers: [exact, regex]; a valid bare pattern runs as regex and fuses with exact', () => {
    const r: SearchEnvelope = idx.search('gard.n', { tiers: ['exact', 'regex'] });
    assert.deepStrictEqual(r.errors, []);
    assert.ok(r.hits.some((h) => h.path === '/vault/alpha.md'), 'the regex tier ran');
  });

});

describe('search() -- multi-tier fusion (RRF by rank, never raw score)', () => {

  const idx = createSearchIndex(FILES);

  it(
    'tiers: [exact, fuzzy] fuses both lists; a file ranked by BOTH outranks a one-tier hit',
    () => {
      const fused: SearchEnvelope = idx.search('garden', { tiers: ['exact', 'fuzzy'] });
      const paths: string[] = fused.hits.map((h) => h.path);
      // beta ('gardens') is fuzzy-only — fusion must carry it in…
      assert.ok(paths.includes('/vault/beta.md'), 'the fuzzy-only hit survives fusion');
      // …while alpha, ranked by BOTH tiers, fuses to the TOP (two reciprocal ranks beat one)
      assert.strictEqual(fused.hits[0].path, '/vault/alpha.md');
    },
  );

  it('a single-tier policy answers that tier alone (no fusion pass)', () => {
    const r: SearchEnvelope = idx.search('garden', { tiers: ['exact'] });
    assert.ok(r.hits.every((h) => h.matches.length > 0));
    assert.ok(r.hits.some((h) => h.path === '/vault/alpha.md'));
  });

  it(
    'query syntax OVERRIDES tier policy (/re/ runs the regex tier even under tiers: [fuzzy])',
    () => {
      const r: SearchEnvelope = idx.search('/gard\\w+/', { tiers: ['fuzzy'] });
      assert.ok(r.hits.length >= 2, 'the regex tier ran');
      assert.ok(r.hits[0].matches[0].spans[0].length >= 'garden'.length);
    },
  );

});

describe('search() -- per-QUERY engine opts (one shared index, per-consumer knobs)', () => {

  it('fuzzy tolerance is a query opt: RETRIEVAL widens per call on one engine', () => {
    // observed at the engine port: the orchestrator's literal-confirmation policy
    // (pinned elsewhere) drops typo-only hits from final results by design.
    const engine = createMiniSearchEngine();
    engine.add({ id: '/v/a.md', filename: 'a', body: 'the garden grows', metadata: '' });
    assert.deepStrictEqual(engine.retrieve('gardn', { fuzzy: 0 }), []);
    assert.ok(engine.retrieve('gardn', { fuzzy: 0.3 }).length >= 1);
  });

  it('field boosts are a query opt: opposite boosts produce opposite orders on ONE index', () => {
    const idx2 = createSearchIndex({
      '/v/garden.md': 'garden mentioned once\n',
      '/v/notes.md': 'garden garden garden\n'
                   + 'garden garden\n',
    });
    const byName = idx2.search('garden', { boosts: { filename: 50, body: 1, metadata: 1 } });
    assert.strictEqual(byName.hits[0].path, '/v/garden.md');
    const byBody = idx2.search('garden', { boosts: { filename: 1, body: 50, metadata: 1 } });
    assert.strictEqual(byBody.hits[0].path, '/v/notes.md');
  });

});
