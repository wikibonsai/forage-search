/** @wikibonsai/forage-search: query-side search over a vault, and unlinked-mention matching */
// search engine
export { createSearchIndex } from './lib/search';
export { createMiniSearchEngine } from './lib/engine-minisearch';
export { createSubstringEngine } from './lib/engine-substring';
export type { SearchIndex } from './lib/search';
export type {
  Engine,
  EngineDoc,
  EngineHit,
  EngineRetrieveOpts,
  SearchEnvelope,
  SearchTier,
  MatchSpan,
  SearchBoosts,
  SearchFields,
  SearchMatch,
  SearchResult,
  SearchIndexOpts,
  SearchQueryOpts,
} from './types';
// unlinked-mention matching: fuzzy (word-boundary / hyphen-aware / stemming) presence of a
// name in prose. the query-side text matcher behind the "unlinked mentions" view. the
// vault-scan orchestration that drives it (cdx + file-contents in) lives in the consumer.
export {
  hasUnlinkedMention,
  findUnlinkedMentionPositions,
  simpleStem,
  extractBodyText,
} from './lib/unlinked';
export type {
  UnlinkedMatchOpts,
  MentionOccurrence,
} from './lib/unlinked';
