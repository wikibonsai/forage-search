import assert from 'node:assert/strict';

import { createSearchIndex } from '../../src/index';
import type { SearchEnvelope, SearchIndex, SearchQueryOpts } from '../../src/index';


// failure tier: each way a pattern is refused, through each way a pattern reaches the regex tier

const LONG: string = 'a'.repeat(600);
const TOO_LONG: string = 'pattern too long (600 > 512): refusing to run it';

interface RefusedCase {
  query: string;
  opts?: SearchQueryOpts;
  /** the one error */
  expected: string;
}

describe('search() -- regex guard', () => {

  const idx: SearchIndex = createSearchIndex({ '/r/a.md': 'aaa (open\n' });

  const testRefused = (params: RefusedCase) => (): void => {
    const r: SearchEnvelope = idx.search(params.query, params.opts);
    assert.deepStrictEqual(r, { hits: [], errors: [params.expected] });
  };

  it('opts.useRegex; an invalid pattern is an error', testRefused({
    query: '(open',
    opts: { useRegex: true },
    expected: 'invalid regex: Invalid regular expression: /(open/: Unterminated group',
  }));

  it('opts.useRegex; a pattern past the length cap is an error', testRefused({
    query: LONG,
    opts: { useRegex: true },
    expected: TOO_LONG,
  }));

  it('tiers: [regex]; a pattern past the length cap is an error', testRefused({
    query: LONG,
    opts: { tiers: ['regex'] },
    expected: TOO_LONG,
  }));

  it('/pattern/; a pattern at the length cap runs', () => {
    assert.deepStrictEqual(idx.search('/' + 'a'.repeat(512) + '/'), { hits: [], errors: [] });
  });

});
