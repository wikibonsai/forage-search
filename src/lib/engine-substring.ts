import type { Engine, EngineDoc, EngineHit, EngineRetrieveOpts } from '../types';

/**
 * zero-dependency substring engine adapter: a linear token scan behind the engine port.
 * No fuzzy, no prefix, so the index degrades to exact tokens on this adapter
 */
export function createSubstringEngine(): Engine {
  const docs: Map<string, EngineDoc> = new Map();
  return {
    capabilities: { fuzzy: false, prefix: false },
    add: (doc: EngineDoc): void => { docs.set(doc.id, doc); },
    discard: (id: string): void => { docs.delete(id); },
    retrieve: (query: string, rOpts?: EngineRetrieveOpts): EngineHit[] => {
      const terms: string[] = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (terms.length === 0) return [];
      const fields: string[] = rOpts?.fields ?? ['filename', 'body', 'metadata'];
      const hits: EngineHit[] = [];
      for (const doc of docs.values()) {
        const record: Record<string, string> = doc as unknown as Record<string, string>;
        const haystack: string = fields.map((f: string): string => record[f] ?? '')
                                       .join('\n')
                                       .toLowerCase();
        // AND when asked; otherwise any term qualifies the doc (ranking by term count)
        const found: number = terms.filter((t: string): boolean => haystack.includes(t)).length;
        const qualifies: boolean = rOpts?.combineAnd ? found === terms.length : found > 0;
        if (qualifies) hits.push({ id: doc.id, score: found });
      }
      return hits.sort((a: EngineHit, b: EngineHit): number => b.score - a.score);
    },
  };
}
