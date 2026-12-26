import assert from 'node:assert/strict';

import * as forage from '../../src/index';


/** each group as listed in the readme */
const SURFACE: Record<string, Record<string, string>> = {
  'search': {
    createSearchIndex: 'function',
  },
  'engines': {
    createMiniSearchEngine: 'function',
    createSubstringEngine: 'function',
  },
  'unlinked mentions': {
    hasUnlinkedMention: 'function',
    findUnlinkedMentionPositions: 'function',
    simpleStem: 'function',
    extractBodyText: 'function',
  },
};

describe('contract: the package surface', () => {

  describe('happy path', () => {

    it('exports exactly the documented values, by kind', () => {
      const expected: Record<string, string> = Object.assign({}, ...Object.values(SURFACE));
      const exports: Record<string, unknown> = forage;
      const actual: Record<string, string> = Object.fromEntries(
        Object.keys(exports).sort().map((k: string): [string, string] => [k, typeof exports[k]]),
      );
      assert.deepStrictEqual(actual, Object.fromEntries(Object.entries(expected).sort()));
    });

  });

});
