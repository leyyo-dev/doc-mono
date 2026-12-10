import { describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { testMatch } from '@leyyo/core/testing';
import { FormLayoutItems, LEYYO_KEYWORD, WidgetTypeItems } from '@leyyo/doc-types';
import * as doc from '@leyyo/doc';

describe('doc types', () => {
  test('[doc-t183] the package imports only its own files, and @leyyo/doc gives the same values', () => {
    const dir = new URL('../src/', import.meta.url);
    for (const file of readdirSync(dir)) {
      const source = readFileSync(new URL(file, dir), 'utf8');
      for (const [, from] of source.matchAll(/from '([^']+)'/g)) {
        assert.ok(from?.startsWith('./'), `${file} imports ${String(from)}`);
      }
    }
    assert.equal(LEYYO_KEYWORD, 'x-leyyo');
    assert.equal(doc.LEYYO_KEYWORD, LEYYO_KEYWORD);
    assert.equal(doc.FormLayoutItems, FormLayoutItems);
    assert.equal(doc.WidgetTypeItems, WidgetTypeItems);
    testMatch.same(FormLayoutItems, ['plain', 'tabs', 'accordion', 'stepper', 'anchor']);
    assert.ok(WidgetTypeItems.includes('multi-money'));
  });
});
