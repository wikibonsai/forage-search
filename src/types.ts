/**
 * Search types: standalone, no framework dependencies
 */

/** A highlighted span within a line. */
export interface MatchSpan {
  /** 0-based column offset within the line. */
  col: number;
  /** Length of the matched text. */
  length: number;
}

/** A single line containing one or more matches. */
export interface SearchMatch {
  /** 0-based line number where the match occurs. */
  line: number;
  /** The full line of text containing the match. */
  lineText: string;
  /** All matched spans on this line, sorted by column. */
  spans: MatchSpan[];
}

/** A file that contains one or more matches. */
export interface SearchResult {
  /** File path (as provided to the index). */
  path: string;
  /** Filename without its folder. */
  filename: string;
  /** All matches within this file, ordered by line. */
  matches: SearchMatch[];
  /** Relevance score (higher = better). */
  score: number;
}

/** Field boost weights for search scoring. */
export interface SearchBoosts {
  /** Boost for filename matches. Default: 3. */
  filename?: number;
  /** Boost for body/content matches. Default: 2. */
  body?: number;
  /** Boost for CAML/YAML metadata matches. Default: 0.5. */
  metadata?: number;
}

/** Options for creating a search index. */
export interface SearchIndexOpts {
  /** Maximum results to return per search. Default: 100. */
  maxResults?: number;
  /** Maximum matches to collect per file. Default: 20. */
  maxMatchesPerFile?: number;
  /** Field boost weights. */
  boosts?: SearchBoosts;
  /** Fuzzy matching tolerance, 0 (exact) to 1 (very fuzzy). Default: 0.2. */
  fuzzy?: number;
  /**
   * read raw text from a live record owned upstream instead of keeping a copy. The
   * owner writes it before calling update/remove; the index never writes it
   */
  corpus?: () => Readonly<Record<string, string>>;
  /** the retrieval engine; default: the MiniSearch adapter (`createMiniSearchEngine()`) */
  engine?: Engine;
}

/** Which fields to search. */
export interface SearchFields {
  /** Search filenames. Default: true. */
  filename?: boolean;
  /** Search file body content. Default: true. */
  body?: boolean;
  /** Search metadata (CAML attributes + YAML frontmatter). Default: true. */
  metadata?: boolean;
}

/** Options for a single search query. */
export interface SearchQueryOpts {
  /** Case-sensitive search. Default: false. */
  caseSensitive?: boolean;
  /** Use regular expression matching. Default: false. */
  useRegex?: boolean;
  /** Match whole words only. Default: false. */
  wholeWord?: boolean;
  /** Which fields to search. Default: all fields. */
  fields?: SearchFields;
  /** Maximum results to return. Overrides index-level maxResults. */
  maxResults?: number;
  /**
   * per-consumer tier POLICY (query syntax still overrides: /re/ forces the regex
   * tier). More than one tier → results fuse by rank (RRF). Default: ['fuzzy']
   */
  tiers?: SearchTier[];
  /** fuzzy tolerance for THIS query, 0 (exact) to 1. Overrides the index default */
  fuzzy?: number;
  /** field boost weights for THIS query. Override the index default */
  boosts?: SearchBoosts;
}

// engine port: retrieval only (ranked ids + scores); confirmation and spans stay in search.ts

/** the per-file document shape fed to an engine (id = path) */
export interface EngineDoc {
  id: string;
  filename: string;
  body: string;
  metadata: string;
}

/**
 * a ranked retrieval hit: which doc, how strong. Scores are engine-local —
 * NEVER compared across engines or tiers (fusion is by rank, RRF)
 */
export interface EngineHit {
  id: string;
  score: number;
}

/** per-query retrieval options an engine takes */
export interface EngineRetrieveOpts {
  /** doc fields to retrieve over (filename / body / metadata); absent → all */
  fields?: string[];
  /** whole-token candidates: disable fuzzy/prefix expansion */
  exactTokens?: boolean;
  /** every token must be present (AND) */
  combineAnd?: boolean;
  /** per-query fuzzy tolerance (engines without the capability ignore it) */
  fuzzy?: number;
  /** per-query field boosts (ranking engines only) */
  boosts?: SearchBoosts;
}

/** the engine port: an adapter that indexes docs and retrieves ranked hits for a query */
export interface Engine {
  /** what this adapter can do; forage degrades when a capability is absent */
  capabilities: { fuzzy: boolean; prefix: boolean };
  add(doc: EngineDoc): void;
  discard(id: string): void;
  retrieve(query: string, opts?: EngineRetrieveOpts): EngineHit[];
}

// orchestrator

/** the lexical search tiers */
export type SearchTier = 'exact' | 'regex' | 'fuzzy';

/**
 * the search answer: hits and errors coexist, so a tier that cannot run (an invalid regex)
 * is reported next to the hits the other tiers found
 */
export interface SearchEnvelope {
  hits: SearchResult[];
  errors: string[];
}
