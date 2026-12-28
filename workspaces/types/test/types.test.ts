import { describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { testMatch } from '@leyyo/core/testing';
import {
  FormLayoutItems,
  LEYYO_KEYWORD,
  WIDGET_OPTION_KEYS,
  WidgetTypeItems,
} from '@leyyo/doc-types';
import * as doc from '@leyyo/doc';

describe('doc types', () => {
  test('[doc-t183] the package imports only its own files, and @leyyo/doc gives the same values', () => {
    const dir = new URL('../src/', import.meta.url);
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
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

  test('[doc-t221] the -wide widgets are widget types that read selected', () => {
    for (const type of ['money-wide', 'unit-wide', 'date-wide'] as const) {
      assert.ok(WidgetTypeItems.includes(type));
      assert.ok(WIDGET_OPTION_KEYS[type].includes('selected'));
    }
    assert.ok(WIDGET_OPTION_KEYS['unit-wide'].includes('lookup'));
  });

  test('[doc-t223] fiscal-wide reads the selected countries and the country of a new value', () => {
    assert.ok(WidgetTypeItems.includes('fiscal-wide'));
    assert.deepEqual(WIDGET_OPTION_KEYS['fiscal-wide'], ['selected', 'country', 'lookup']);
  });

  test('[doc-t224] date-wide and fiscal-wide read the lookup of their time zones or countries', () => {
    assert.deepEqual(WIDGET_OPTION_KEYS['date-wide'], ['selected', 'lookup']);
    assert.ok(WIDGET_OPTION_KEYS['fiscal-wide'].includes('lookup'));
  });
});
