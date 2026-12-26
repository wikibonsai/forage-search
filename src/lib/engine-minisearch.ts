import MiniSearch from 'minisearch';

import type { Engine, EngineDoc, EngineHit, EngineRetrieveOpts, SearchBoosts } from '../types';

export interface MiniSearchEngineOpts {
  boosts?: SearchBoosts;
  /** fuzzy tolerance, 0 (exact) to 1 (very fuzzy). Default: 0.2 */
  fuzzy?: number;
}

/** every field's boost, defaults filled in; a type alias fits MiniSearch's index signature */
type MiniSearchBoosts = {
  filename: number;
  body: number;
  metadata: number;
};

/**
 * the MiniSearch engine adapter: BM25 + fuzzy/prefix retrieval behind the engine port.
 * The DEFAULT adapter; the index wraps it unless another engine is injected
 */
export function createMiniSearchEngine(opts?: MiniSearchEngineOpts): Engine {
  const boosts: MiniSearchBoosts = {
    filename: opts?.boosts?.filename ?? 3,
    body: opts?.boosts?.body ?? 2,
    metadata: opts?.boosts?.metadata ?? 0.5,
  };
  const fuzzy: number = opts?.fuzzy ?? 0.2;
  const mini: MiniSearch<EngineDoc> = new MiniSearch<EngineDoc>({
    fields: ['filename', 'body', 'metadata'],
    storeFields: ['filename'],
    idField: 'id',
    searchOptions: { boost: boosts, fuzzy, prefix: true },
  });
  const known: Set<string> = new Set();
  return {
    capabilities: { fuzzy: true, prefix: true },
    add: (doc: EngineDoc): void => {
      if (known.has(doc.id)) mini.discard(doc.id);
      known.add(doc.id);
      mini.add(doc);
    },
    discard: (id: string): void => {
      if (known.has(id)) {
        mini.discard(id);
        known.delete(id);
      }
    },
    retrieve: (query: string, rOpts?: EngineRetrieveOpts): EngineHit[] => {
      return mini.search(query, {
        // exactTokens wins over a per-query fuzzy (whole-token retrieval is the point)
        ...(rOpts?.exactTokens
          ? { fuzzy: false, prefix: false }
          : (rOpts?.fuzzy !== undefined ? { fuzzy: rOpts.fuzzy } : {})),
        ...(rOpts?.combineAnd ? { combineWith: 'AND' as const } : {}),
        ...(rOpts?.fields ? { fields: rOpts.fields } : {}),
        ...(rOpts?.boosts ? { boost: {
          filename: rOpts.boosts.filename ?? 1,
          body: rOpts.boosts.body ?? 1,
          metadata: rOpts.boosts.metadata ?? 1,
        } } : {}),
      }).map((h): EngineHit => ({ id: h.id as string, score: h.score }));
    },
  };
}
