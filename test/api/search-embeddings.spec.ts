// semantic / vector-embeddings tier (see README "search kinds"): NOT YET IMPLEMENTED.
//
// Intent stubs only: the API shape hangs on the retrieval-decision ruling
// (port-vs-peer: does forage-search own the vector index via an injected port,
// or fuse an external semantic-search peer?) and lands with ★vector-index +
// ★rrf-fusion (_roadmap/plan--optimization.md, LANE E). Flesh these out when
// that lands; until then they pin the orchestrator-level contract that should
// hold under EITHER ruling.

describe('search() -- embeddings', () => {

  describe('contract', () => {

    it('opts; off by default; enabled via injected opts');

    it('results; common SearchResult shape (path, filename, score)');

    it('vectors; injected source; forage-search stays stateless (no encoder, no stored index)');

    it('fusion; by rank (rrf), not raw score (cosine and bm25 are incommensurable)');

    it(
      'results; span-less hits; surface snippet/nearest-line instead of dropping via the literal-confirmation filter',
    );

    it('degrade; vector source missing/unready; lexical tiers only, no throw');

  });

  describe('activation mapping (circuits)', () => {

    // README lists this as a search kind; no implementable contract yet, so placeholder only.
    it('define a contract before stubbing behavior');

  });

});
