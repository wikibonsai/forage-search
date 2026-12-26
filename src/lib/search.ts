/**
 * The tier orchestrator over the engine port: query syntax picks the tier, else opts.tiers;
 * more than one tier fuses by rank (RRF). Engines retrieve; confirmation and spans live here
 */

import * as twine from '@wikibonsai/twine-utils';

import { createMiniSearchEngine } from './engine-minisearch';
import { wholeWordMatches } from './word';
import type {
  Engine,
  EngineHit,
  MatchSpan,
  SearchEnvelope,
  SearchFields,
  SearchMatch,
  SearchResult,
  SearchIndexOpts,
  SearchQueryOpts,
  SearchTier,
} from '../types';

/** a search index over a vault's files: search it, and keep it current one file at a time */
export interface SearchIndex {
  /** search the index: tier orchestration + the envelope answer */
  search(query: string, opts?: SearchQueryOpts): SearchEnvelope;
  /** Add or replace a file in the index. */
  update(path: string, content: string): void;
  /** Remove a file from the index. */
  remove(path: string): void;
}

// defaults

const DEFAULT_MAX_RESULTS: number = 100;
const DEFAULT_MAX_MATCHES_PER_FILE: number = 20;
const DEFAULT_TIERS: SearchTier[] = ['fuzzy'];
/** the ReDoS guard: a user-supplied /pattern/ longer than this is refused loudly */
const MAX_PATTERN_LENGTH: number = 512;
/** RRF constant: rank dampening (the standard 60) */
const RRF_K: number = 60;

// CAML attribute line: `: key :: value`
const CAML_LINE: RegExp = /^: .+ ::/;

// helpers

/** the spans found on one line, keyed by line number in the match maps below */
interface LineMatch {
  lineText: string;
  spans: MatchSpan[];
}

/** how `findMatches` reads the query against a file's lines */
interface FindMatchesOpts {
  caseSensitive: boolean;
  /** stop after this many matching lines */
  maxMatches: number;
  fields: SearchFields | undefined;
  wholeWord: boolean;
  /** the query IS the pattern; callers validate it first (see `regexError`) */
  useRegex: boolean;
  phrase: boolean;
}

/** the parsed per-query intent (query syntax beats opts; opts fill the rest) */
interface QueryIntent {
  coreQuery: string;
  useRegex: boolean;
  phrase: boolean;
  wholeWord: boolean;
  multiWord: boolean;
}

/** Whether a line is metadata (CAML attribute or inside YAML frontmatter). */
function isMetadataLine(line: string): boolean {
  return CAML_LINE.test(line);
}

/**
 * Split raw file content into body and metadata strings.
 * - metadata: CAML `: key :: value` lines + YAML frontmatter block
 * - body: everything else
 */
function splitContent(content: string): { body: string; metadata: string } {
  const lines: string[] = content.split('\n');
  const bodyLines: string[] = [];
  const metaLines: string[] = [];

  // YAML frontmatter: between --- fences at the start of the file
  const frontmatter: twine.FrontmatterMatch = twine.getFrontmatter(content);
  for (let i: number = 0; i < lines.length; i++) {
    const line: string = lines[i];
    if (i <= frontmatter.line || isMetadataLine(line)) {
      metaLines.push(line);
    } else {
      bodyLines.push(line);
    }
  }

  return {
    body: bodyLines.join('\n'),
    metadata: metaLines.join('\n'),
  };
}

/**
 * Find all substring matches of `query` in `content`, grouped by line.
 * Each line appears at most once; multiple hits on the same line are
 * consolidated into a single SearchMatch with multiple spans.
 * Body matches are returned first, metadata matches after.
 */
function findMatches(content: string, query: string, opts: FindMatchesOpts): SearchMatch[] {
  const { caseSensitive, maxMatches, fields, wholeWord, useRegex, phrase } = opts;
  const showBody: boolean = fields?.body !== false;
  const showMeta: boolean = fields?.metadata !== false;

  // collect raw spans grouped by line number
  const bodyLines: Map<number, LineMatch> = new Map();
  const metaLines: Map<number, LineMatch> = new Map();
  const lines: string[] = content.split('\n');
  // regex + phrase: the whole query is ONE term; else per-word terms
  const terms: string[] = (useRegex || phrase) ? [query] : query.trim().split(/\s+/);

  let totalLines: number = 0;
  // track yaml frontmatter state
  const frontmatter: twine.FrontmatterMatch = twine.getFrontmatter(content);
  for (let lineNum: number = 0; lineNum < lines.length; lineNum++) {
    const line: string = lines[lineNum];

    // a closed block's fence lines hold nothing to match
    if (frontmatter.fence === 'closed' && (lineNum === 0 || lineNum === frontmatter.line)) continue;
    const isMeta: boolean = lineNum <= frontmatter.line || isMetadataLine(line);

    // skip lines based on field filter
    if (isMeta && !showMeta) continue;
    if (!isMeta && !showBody) continue;

    const target: Map<number, LineMatch> = isMeta ? metaLines : bodyLines;

    const searchLine: string = caseSensitive ? line : line.toLowerCase();
    let hasMatch: boolean = false;

    for (const term of terms) {
      function pushSpan(col: number, len: number): void {
        if (!target.has(lineNum)) target.set(lineNum, { lineText: line, spans: [] });
        target.get(lineNum)!.spans.push({ col, length: len });
        hasMatch = true;
      }
      if (useRegex) {
        // the term IS the pattern. span length is the ACTUAL match length (regex matches vary).
        const flags: string = caseSensitive ? 'g' : 'gi';
        const re: RegExp = new RegExp(term, flags);
        let m: RegExpExecArray | null;
        while ((m = re.exec(line)) !== null) {
          if (m[0].length > 0) pushSpan(m.index, m[0].length);
          if (m.index === re.lastIndex) re.lastIndex++;   // guard against zero-width loop
        }
      } else if (wholeWord) {
        // the term with no word character glued to either side (word.ts)
        for (const w of wholeWordMatches(term, line, !caseSensitive)) pushSpan(w.index, w.length);
      } else {
        const searchTerm: string = caseSensitive ? term : term.toLowerCase();
        let startPos: number = 0;
        while (startPos < searchLine.length) {
          const idx: number = searchLine.indexOf(searchTerm, startPos);
          if (idx === -1) break;
          pushSpan(idx, term.length);
          startPos = idx + 1;
        }
      }
    }

    if (hasMatch) {
      totalLines++;
      if (totalLines >= maxMatches) break;
    }
  }

  // convert maps to sorted arrays, body first
  function toMatches(map: Map<number, LineMatch>): SearchMatch[] {
    return Array.from(map.entries())
                .sort(([a], [b]) => a - b)
                .map(([lineNum, { lineText, spans }]) => ({
                  line: lineNum,
                  lineText,
                  spans: spans.sort((a, b) => a.col - b.col),
                }));
  }

  return [...toMatches(bodyLines), ...toMatches(metaLines)];
}

function parseQuery(query: string, queryOpts?: SearchQueryOpts): QueryIntent {
  let coreQuery: string = query.trim();
  let wholeWord: boolean = queryOpts?.wholeWord ?? false;
  let useRegex: boolean = queryOpts?.useRegex ?? false;
  let phrase: boolean = false;
  const reWrap: RegExpMatchArray | null = coreQuery.match(/^\/(.+)\/$/);
  if (reWrap) {
    // regex MUST be explicit (/.../): its metachars overlap normal terms, so it
    // can't be safely sniffed from a bare query.
    coreQuery = reWrap[1];
    useRegex = true;
  } else {
    const quoted: RegExpMatchArray | null = coreQuery.match(/^"(.+)"$/);
    if (quoted) {
      // "…" = an exact adjacent PHRASE, matched literally, not split into per-word terms
      coreQuery = quoted[1].trim();
      phrase = true;
    } else if (/^\s/.test(query) && /\s$/.test(query)) {
      wholeWord = true;
    }
  }
  // an UNQUOTED multi-word query = AND of whole-word tokens
  const multiWord: boolean = !useRegex && !phrase && /\s/.test(coreQuery);
  if (multiWord) wholeWord = true;
  return { coreQuery, useRegex, phrase, wholeWord, multiWord };
}

/** why a regex pattern is refused (too long, or invalid), or undefined when it may run */
function regexError(pattern: string): string | undefined {
  if (pattern.length > MAX_PATTERN_LENGTH) {
    return `pattern too long (${pattern.length} > ${MAX_PATTERN_LENGTH}): refusing to run it`;
  }
  try {
    new RegExp(pattern);
    return undefined;
  } catch (e: unknown) {
    return `invalid regex: ${e instanceof Error ? e.message : String(e)}`;
  }
}

// index

/**
 * Create a search index from a map of file paths to content.
 * Retrieval runs through the engine port (default: the MiniSearch adapter); `opts.engine` swaps it
 */
export function createSearchIndex(
  files: Record<string, string>,
  opts?: SearchIndexOpts,
): SearchIndex {
  const maxResults: number = opts?.maxResults ?? DEFAULT_MAX_RESULTS;
  const maxMatchesPerFile: number = opts?.maxMatchesPerFile ?? DEFAULT_MAX_MATCHES_PER_FILE;
  const engine: Engine = opts?.engine
                      ?? createMiniSearchEngine({ boosts: opts?.boosts, fuzzy: opts?.fuzzy });

  // raw content for forage-side match extraction (engines retrieve ids only): the
  // host's live record when given, else a private copy
  const owned: Record<string, string> = opts?.corpus ? {} : { ...files };
  function corpus(): Readonly<Record<string, string>> {
    return opts?.corpus ? opts.corpus() : owned;
  }
  // engine membership: a host writes text BEFORE update/remove, so text presence can't answer it
  const indexed: Set<string> = new Set();

  function addToEngine(path: string, content: string): void {
    const { body, metadata } = splitContent(content);
    indexed.add(path);
    engine.add({
      id: path,
      filename: twine.basename(path).replace(/\.md$/, ''),
      body,
      metadata,
    });
  }

  for (const [path, content] of Object.entries(files)) {
    addToEngine(path, content);
  }

  // ── tiers (retrieval via the engine; confirmation + spans forage-side) ──

  function enabledFields(fields?: SearchFields): string[] {
    const out: string[] = [];
    if (fields?.filename !== false) out.push('filename');
    if (fields?.body !== false) out.push('body');
    if (fields?.metadata !== false) out.push('metadata');
    return out;
  }

  // engine retrieval + literal confirmation; `exactTokens` picks the exact vs fuzzy
  // flavor (and a no-fuzzy engine always degrades to exact tokens).
  function lexicalTier(
    intent: QueryIntent,
    queryOpts: SearchQueryOpts | undefined,
    exactTokens: boolean,
    limit: number,
  ): SearchResult[] {
    const caseSensitive: boolean = queryOpts?.caseSensitive ?? false;
    const fields: SearchFields | undefined = queryOpts?.fields;
    const searchFields: string[] = enabledFields(fields);
    if (searchFields.length === 0) return [];

    const engineHits: EngineHit[] = engine.retrieve(intent.coreQuery, {
      exactTokens: exactTokens || !engine.capabilities.fuzzy,
      combineAnd: intent.phrase || intent.multiWord,
      fields: searchFields,
      ...(queryOpts?.fuzzy !== undefined ? { fuzzy: queryOpts.fuzzy } : {}),
      ...(queryOpts?.boosts ? { boosts: queryOpts.boosts } : {}),
    });

    const results: SearchResult[] = [];
    const texts: Readonly<Record<string, string>> = corpus();
    for (const hit of engineHits) {
      if (results.length >= limit) break;
      const content: string | undefined = texts[hit.id];
      if (content === undefined) continue;

      // filename-only matches don't need line-level match extraction
      const filenameOnly: boolean = searchFields.length === 1 && searchFields[0] === 'filename';
      const matches: SearchMatch[] = filenameOnly
                                   ? []
                                   : findMatches(content, intent.coreQuery, {
                                     caseSensitive,
                                     maxMatches: maxMatchesPerFile,
                                     fields,
                                     wholeWord: intent.wholeWord,
                                     useRegex: false,
                                     phrase: intent.phrase,
                                   });

      // orchestrator policy: a hit with no literal match has nothing to highlight, so it is dropped
      // (filename-only results keep their empty matches)
      if (matches.length === 0 && !filenameOnly) continue;

      results.push({ path: hit.id, filename: twine.basename(hit.id), matches, score: hit.score });
    }
    return results;
  }

  // regex tier: a linear corpus scan with the native RegExp; corpus order, flat score
  function regexTier(
    intent: QueryIntent,
    queryOpts: SearchQueryOpts | undefined,
    limit: number,
  ): SearchResult[] {
    const caseSensitive: boolean = queryOpts?.caseSensitive ?? false;
    const fields: SearchFields | undefined = queryOpts?.fields;
    const results: SearchResult[] = [];
    for (const [path, content] of Object.entries(corpus())) {
      if (results.length >= limit) break;
      const matches: SearchMatch[] = findMatches(content, intent.coreQuery, {
        caseSensitive,
        maxMatches: maxMatchesPerFile,
        fields,
        wholeWord: false,
        useRegex: true,
        phrase: false,
      });
      if (matches.length === 0) continue;
      results.push({ path, filename: twine.basename(path), matches, score: 1 });
    }
    return results;
  }

  // fuse ranked tier lists by Reciprocal Rank Fusion; raw scores never cross tier boundaries
  function fuseByRank(lists: SearchResult[][], limit: number): SearchResult[] {
    const fused: Map<string, { result: SearchResult; score: number }> = new Map();
    for (const list of lists) {
      list.forEach((result: SearchResult, rank: number): void => {
        const entry: { result: SearchResult; score: number } | undefined = fused.get(result.path);
        const rrf: number = 1 / (RRF_K + rank + 1);
        if (entry) {
          entry.score += rrf;
          // keep the richer match set (the exact tier extracts tighter spans)
          if (result.matches.length > entry.result.matches.length) entry.result = result;
        } else {
          fused.set(result.path, { result, score: rrf });
        }
      });
    }
    return Array.from(fused.values())
                .sort((a, b) => b.score - a.score)
                .map(({ result, score }): SearchResult => ({ ...result, score }))
                .slice(0, limit);
  }

  // ── the orchestrator ──

  function search(query: string, queryOpts?: SearchQueryOpts): SearchEnvelope {
    if (!query || !query.trim()) return { hits: [], errors: [] };

    const limit: number = queryOpts?.maxResults ?? maxResults;
    const intent: QueryIntent = parseQuery(query, queryOpts);
    if (!intent.coreQuery) return { hits: [], errors: [] };

    // regex intent: refuse loudly, never silently
    if (intent.useRegex) {
      const refused: string | undefined = regexError(intent.coreQuery);
      if (refused !== undefined) return { hits: [], errors: [refused] };
      return { hits: regexTier(intent, queryOpts, limit), errors: [] };
    }

    // exact-intent syntax (phrase / padding / multi-word) overrides tier policy
    if (intent.phrase || intent.wholeWord || (queryOpts?.caseSensitive ?? false)) {
      return { hits: lexicalTier(intent, queryOpts, true, limit), errors: [] };
    }

    // per-consumer tier policy (default: fuzzy). a regex tier here runs the bare
    // query as the pattern; one it can't run is reported while the other tiers answer.
    const tiers: SearchTier[] = queryOpts?.tiers ?? DEFAULT_TIERS;
    const lists: SearchResult[][] = [];
    const errors: string[] = [];
    for (const tier of tiers) {
      if (tier === 'regex') {
        const refused: string | undefined = regexError(intent.coreQuery);
        if (refused !== undefined) { errors.push(refused); continue; }
        lists.push(regexTier(intent, queryOpts, limit));
      } else {
        lists.push(lexicalTier(intent, queryOpts, tier === 'exact', limit));
      }
    }
    const hits: SearchResult[] = lists.length === 1 ? lists[0] : fuseByRank(lists, limit);
    return { hits, errors };
  }

  function update(path: string, content: string): void {
    if (indexed.has(path)) {
      engine.discard(path);
    }
    if (!opts?.corpus) { owned[path] = content; }
    addToEngine(path, content);
  }

  function remove(path: string): void {
    if (indexed.has(path)) {
      engine.discard(path);
      indexed.delete(path);
    }
    if (!opts?.corpus) { delete owned[path]; }
  }

  return { search, update, remove };
}
