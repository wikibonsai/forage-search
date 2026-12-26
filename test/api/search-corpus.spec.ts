import assert from 'node:assert/strict';

import { createSearchIndex } from '../../src/index';
import type { SearchIndex } from '../../src/index';


describe('createSearchIndex: a hosted corpus (text owned upstream)', () => {

  function hosted(
    seed: Record<string, string>,
  ): { live: Record<string, string>; idx: SearchIndex } {
    const live: Record<string, string> = { ...seed };
    return { live, idx: createSearchIndex(live, { corpus: () => live }) };
  }

  it('match spans read the host\'s text, not a copy', () => {
    const { live, idx } = hosted({ '/a.md': 'first line garden\n' });
    live['/a.md'] = 'pushed down\n'
                  + 'second line garden\n';
    const [result] = idx.search('garden').hits;
    assert.strictEqual(result.matches[0].lineText, 'second line garden');
  });

  it('the regex tier scans the host\'s text', () => {
    const { live, idx } = hosted({ '/a.md': 'alpha\n' });
    live['/b.md'] = 'beta\n';
    assert.deepStrictEqual(idx.search('/beta/').hits.map((h) => h.path), ['/b.md']);
  });

  it('update of a file the host already holds indexes it as new', () => {
    const { live, idx } = hosted({ '/a.md': 'alpha\n' });
    live['/b.md'] = 'brand new\n';
    idx.update('/b.md', 'brand new\n');
    assert.deepStrictEqual(idx.search('brand').hits.map((h) => h.path), ['/b.md']);
  });

  it('update replaces an indexed file', () => {
    const { live, idx } = hosted({ '/a.md': 'alpha\n' });
    live['/a.md'] = 'omega\n';
    idx.update('/a.md', 'omega\n');
    assert.strictEqual(idx.search('alpha').hits.length, 0);
    assert.strictEqual(idx.search('omega').hits.length, 1);
  });

  it('remove of a file the host already dropped evicts it from the engine', () => {
    const { live, idx } = hosted({ '/a.md': 'alpha\n' });
    delete live['/a.md'];
    idx.remove('/a.md');
    assert.strictEqual(idx.search('alpha').hits.length, 0);
  });

  it('remove of an unknown file is a no-op', () => {
    const { idx } = hosted({ '/a.md': 'alpha\n' });
    assert.doesNotThrow(() => idx.remove('/nope.md'));
  });

  it('the index never writes the host\'s record', () => {
    const { live, idx } = hosted({ '/a.md': 'alpha\n' });
    idx.update('/b.md', 'beta\n');
    idx.remove('/a.md');
    assert.deepStrictEqual(live, { '/a.md': 'alpha\n' });
  });

  it('FAILURE: a corpus reader that throws surfaces through search', () => {
    const idx: SearchIndex = createSearchIndex({ '/a.md': 'alpha\n' }, {
      corpus: () => { throw new Error('store down'); },
    });
    assert.throws(() => idx.search('alpha'), /store down/);
  });

  it('standalone: with no corpus the index keeps its own copy', () => {
    const files: Record<string, string> = { '/a.md': 'alpha\n' };
    const idx: SearchIndex = createSearchIndex(files);
    files['/a.md'] = 'changed\n';
    assert.strictEqual(idx.search('alpha').hits.length, 1);
    idx.update('/b.md', 'beta\n');
    assert.deepStrictEqual(files, { '/a.md': 'changed\n' });
  });

});
