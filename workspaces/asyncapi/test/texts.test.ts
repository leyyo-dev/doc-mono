import { describe, expect, it } from 'vitest';
import { AsyncApiAreaItems } from '@leyyo/doc-asyncapi';
import en from '../src/assets/i18n/en.json' with { type: 'json' };

// Every exported literal value has an en text (the leyyo `txt` rule).
const texts = en as Record<string, Record<string, string> | undefined>;

describe('[2.1] en texts', () => {
  it('[2.1.1] every literal value has a text', () => {
    for (const value of AsyncApiAreaItems) {
      expect(texts['leyyo.doc.asyncapi.AsyncApiArea']?.[value], value).toBeTypeOf('string');
    }
  });
});
