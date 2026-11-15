import { describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { AsyncApiAreaItems } from '@leyyo/doc-asyncapi';
import en from '../src/assets/i18n/en.json' with { type: 'json' };

// Every exported literal value has an en text (the leyyo `txt` rule).
const texts = en as Record<string, Record<string, string> | undefined>;

describe('[2.1] en texts', () => {
  test('[2.1.1] every literal value has a text', () => {
    for (const value of AsyncApiAreaItems) {
      assert.equal(typeof texts['leyyo.doc.asyncapi.AsyncApiArea']?.[value], 'string', value);
    }
  });
});
