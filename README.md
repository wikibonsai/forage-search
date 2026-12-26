# forage-search

[![A WikiBonsai Project](https://img.shields.io/badge/%F0%9F%8E%8B-A%20WikiBonsai%20Project-brightgreen)](https://github.com/wikibonsai/wikibonsai)
[![underhood: no magic](https://underhood-badge.netlify.app/badges/code-only.svg)](https://underhood-badge.netlify.app)
[![NPM package](https://img.shields.io/npm/v/@wikibonsai/forage-search)](https://npmjs.org/package/@wikibonsai/forage-search)

A package for full-text search: Literal string matching, regex search, fuzzy matching.

The name nods to [optimal foraging theory](https://en.wikipedia.org/wiki/Optimal_foraging_theory) and [Pirolli & Card's "Information Foraging" (1999)](https://doi.org/10.1037/0033-295X.106.4.643): explore vs exploit, information scent, information patches.

🔍 Forage for finds in your [🎋 WikiBonsai](https://github.com/wikibonsai/wikibonsai) knowledge layer.

## Install

Install with [npm](https://docs.npmjs.com/cli/v9/commands/npm-install):

```bash
$ npm install @wikibonsai/forage-search
```

## Use

```js
import * as forage from '@wikibonsai/forage-search';

const idx = forage.createSearchIndex({ '/vault/note.md': '# Note\n\ncontent...' });

idx.search('garden');                            // fuzzy/prefix + BM25 (default)
idx.search('"garden"');                          // whole-word (also:  garden  space-padded)
idx.search('"digital garden"');                  // exact phrase (adjacent words)
idx.search('/gard.n/');                          // regex (explicit /slashes/ only)
idx.search('garden', { caseSensitive: true });   // exact-case (retrieval becomes whole-token)
idx.search('garden', { fields: { metadata: false } });  // field filter (filename/body/metadata)

idx.update('/vault/note.md', 'new content');     // incremental re-index
idx.remove('/vault/note.md');

// result: { hits: [{ path, filename, score, matches: [{ line, lineText, spans: [{ col, length }] }] }], errors: [] }
```

## Behavior

### Search Kinds

Tiers of the search hierarchy, cheap to expensive:

| tier                         | status | mechanism                                                                                     |
|------------------------------|--------|-----------------------------------------------------------------------------------------------|
| exact char-matching          | ✅      | literal substring; whole-word; case-sensitive                                                 |
| regex                        | ✅      | `/pattern/` → linear corpus scan (native `RegExp`, bypasses the token index)                  |
| fuzzy                        | ✅      | MiniSearch fuzzy/prefix retrieval + BM25 scoring w/ field boosts                              |
| semantic / vector embeddings | 🚧      | injected vector index; RRF fusion w/ lexical + graph signals (`plan--optimization.md` LANE E) |

(A further "activation mapping" tier, matching by model-internal features, is conceivable through the same injected-vector port, but is not planned; see the weights-to-notes bridge idea.)

`search()` picks the tier from the query syntax (`/pattern/`, `"phrase"`, padding, more than one word), and otherwise from `opts.tiers` (default `['fuzzy']`). When more than one tier runs, results fuse by rank (RRF), never by raw score (cosine and BM25 are incommensurable). Retrieval runs through an engine (`createMiniSearchEngine()` by default, `createSubstringEngine()` for a zero-dependency scan); confirming hits and extracting spans happen in the index.

### Behavior Notes

Documented intent (each is pinned by a spec):

- **Fuzzy-only hits are dropped**: a typo query (`gardn`) fuzzy-retrieves candidates, but body results with no literal substring to highlight are filtered out. Fuzzy retrieval is only visible through filename-only field searches (which carry no line matches by design).
- **Quoted queries are whole-word, and a quoted phrase is adjacent**: `"garden"` matches the whole word; `"digital garden"` matches only the adjacent phrase, as one span. An unquoted `digital garden` matches files containing both words anywhere, each as a whole word.
- **A word is a word in any script**: a word is a run of letters, digits and combining marks, so `café zürich` and ` 東京 ` match whole words. A term is whole when no word character (and no `_`) is glued to either side, so ` c++ ` matches `c++ rocks` but not `c++x`.
- **`caseSensitive` implies whole-token retrieval**: candidates come from exact token lookup (no prefix/fuzzy), then literal casing is confirmed line-by-line.
- **Regex results are unranked**: flat score of 1, corpus order.
- **An unusable pattern is an error, never an empty result**: a pattern the host `RegExp` rejects, or one past the length cap, lands in `errors`. This holds for `/pattern/` syntax and for a bare query run under `tiers: ['regex']`; the other tiers in the policy still answer.
- **CAML detection is strict**: `: key :: value` (spaced) is metadata; `:key::value` is body.
- **A frontmatter block needs its closing fence**: `---` alone on line 0 opens yaml frontmatter only when a later `---` line closes it (a CRLF's CR and trailing whitespace allowed). An opening fence that no line closes is ordinary note text, so the lines below it are body; `----` on line 0 is no fence. The fence rule is twine-utils' `getFrontmatter()`, and `extractBodyText()` and `findUnlinkedMentionPositions()` read it the same way.
- **Metadata ordering**: within a file, body matches sort before metadata (caml + yaml) matches.

### Tests

Specs are organized by tier: `search.spec.ts` (index: lifecycle, shape, limits, ordering) · `search-exact` · `search-regex` · `search-fuzzy` · `search-embeddings` (intent stubs) · `search-corpus` (a hosted corpus) · `orchestrator` (the envelope, tier policy, fusion) · `engine-conformance` (every engine adapter) · `unlinked`.

## System

```mermaid
%% wb:diagram system
%% wb:unbound consumers
%% wb:role purple = owns state
%% wb:role blue = stateless compute
flowchart TB
    subgraph index[" "]
        engines["<b>engines</b><br/>retrieve ranked ids for a query<br/>owns: the token index<hr/><i>src/lib/engine-minisearch.ts, src/lib/engine-substring.ts</i>"]
        search["<b>search</b><br/>picks the tier, confirms hits, extracts spans<br/>owns: its copy of the file text, the result shape<hr/><i>src/lib/search.ts</i>"]
        engines -.->|"docs and a query in, ranked ids out"| search
    end

    unlinked["<b>unlinked</b><br/>finds a name in prose<br/>owns: nothing<hr/><i>src/lib/unlinked.ts</i>"]

    consumers["<b>consumers</b><br/>own the files"]

    search -.->|"files and a query in, ranked hits and errors out"| consumers
    unlinked -.->|"filename and file text in, mention positions out"| consumers

    style index stroke:#9b7fc7,stroke-width:2px,fill:none
    style unlinked stroke:#5a8fd6,stroke-width:2px,fill:none
    style consumers stroke-dasharray:6 4,fill:none
```

## API

### `createSearchIndex()`

```ts
createSearchIndex(files: Record<string, string>, opts?: SearchIndexOpts): SearchIndex
```

Create a mutable full-text search index from a map of file paths to raw content. Content splits into filename / body / metadata fields (CAML attr lines + YAML frontmatter are metadata) with per-field boosts.

- `files`: path → raw file content for the initial corpus.
- `opts`: index options (`maxResults`, `maxMatchesPerFile`, `boosts`, `fuzzy`). `corpus` reads raw text from a live record owned upstream instead of keeping a copy; the owner writes it before calling `update`/`remove`. `engine` swaps the retrieval engine (default: `createMiniSearchEngine()`).
- returns: a `SearchIndex` with `search(query, opts?)`, `update(path, content)`, and `remove(path)`.

`search()` answers `{ hits, errors }`: a pattern that cannot run lands in `errors` while the other tiers still answer. It understands query syntax in addition to its opts: `/pattern/` runs regex, `"term"` (or a space-padded ` term `) runs whole-word, and `"two words"` runs an exact phrase.

### `createMiniSearchEngine()`

```ts
createMiniSearchEngine(opts?: MiniSearchEngineOpts): Engine
```

The default engine adapter: BM25 retrieval with fuzzy and prefix matching. `createSearchIndex()` wraps it unless another engine is injected.

- `opts`: field `boosts` and `fuzzy` tolerance.
- returns: an `Engine`.

### `createSubstringEngine()`

```ts
createSubstringEngine(): Engine
```

A zero-dependency engine adapter: a linear token scan with no fuzzy or prefix matching. Inject it through `opts.engine` on `createSearchIndex()`, and search degrades to exact tokens.

- returns: an `Engine`.

### `hasUnlinkedMention()`

```ts
hasUnlinkedMention(filename: string, bodyText: string, opts: UnlinkedMatchOpts): boolean
```

Whether `filename` is mentioned in `bodyText` (already stripped of attrs/links; see `extractBodyText()`).

A word is a run of letters, digits and combining marks in any script. `wordBoundary` matches the name only when no word character (and no `_`) is glued to either side, so `café` is found in `(café)` but not in `cafés`; `stemming` splits the prose into words the same way before stemming each.

- `filename`: the name to look for (without `.md`).
- `bodyText`: the prose to search.
- `opts`: matching modes (`wordBoundary`, `hyphenAware`, `stemming`).
- returns: `true` when a mention is found.

### `findUnlinkedMentionPositions()`

```ts
findUnlinkedMentionPositions(filename: string, content: string, opts: UnlinkedMatchOpts): MentionOccurrence[]
```

Position-bearing sibling of `hasUnlinkedMention()`: every unlinked mention of `filename` in RAW `content`, as `{ position, length }` occurrences that slice directly (non-body regions are masked length-preserving, so offsets stay aligned).

- `filename`: the name to look for (without `.md`).
- `content`: the RAW file content.
- `opts`: matching modes (`wordBoundary`, `hyphenAware`, `stemming`).
- returns: occurrences sorted by position, overlaps dropped.

### `simpleStem()`

```ts
simpleStem(word: string): string
```

Simple English suffix stemmer behind the `stemming` mode: strips common inflectional endings (two passes).

- `word`: the word to stem.
- returns: the stemmed, lowercased word.

### `extractBodyText()`

```ts
extractBodyText(raw: string): string
```

Strip file content down to plain body text: removes YAML frontmatter, CAML attr lines (with their indented multi-line values), and wikilinks/wikiembeds. The line-based counterpart to the masking inside `findUnlinkedMentionPositions()`; use this to prepare `bodyText` for `hasUnlinkedMention()`.

- `raw`: the RAW file content.
- returns: prose-only text.
