import { describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { defineValidator, Field, Fqn, Pii } from '@leyyo/core';
import { testMatch, testTool } from '@leyyo/core/testing';
import {
  docOf,
  FormLayoutItems,
  WidgetTypeItems,
  LEYYO_KEYWORD,
  leyyoKeyword,
  SchemaBuilder,
  schemaOf,
  Widget,
  type JsonSchema,
} from '@leyyo/doc';

describe('x-leyyo', () => {
  test('[doc-t175] leyyoKeyword merges into the one object, leaves out undefined and keeps the schema without additions', () => {
    assert.equal(LEYYO_KEYWORD, 'x-leyyo');
    const schema: JsonSchema = { type: 'string', 'x-leyyo': { pii: true, group: 'a' } };
    testMatch.same(leyyoKeyword.add(schema, { group: 'b', topic: undefined, plug: 'live' }), {
      type: 'string',
      'x-leyyo': { pii: true, group: 'b', plug: 'live' },
    });
    // Nothing to add: the same object, no empty x-leyyo.
    assert.equal(leyyoKeyword.add(schema, { topic: undefined }), schema);
    testMatch.same(leyyoKeyword.of({ type: 'string' }), {});
    testMatch.same(leyyoKeyword.of({ 'x-leyyo': ['not', 'an', 'object'] }), {});
    testMatch.same(leyyoKeyword.of(undefined), {});
  });

  test('[doc-t176] the x-leyyo parts of several rules, a pii mark and the unwritten rules end in one object, never in allOf', () => {
    const InMachine = defineValidator({
      fqn: 'com.test.keyword.InMachine',
      message: 'Not a state',
      check: () => undefined,
      properties: {
        'json-schema': () => ({ enum: ['a', 'b'], 'x-leyyo': { stateMachine: 'com.test.M' } }),
      },
    });
    const Related = defineValidator({
      fqn: 'com.test.keyword.Related',
      message: 'Not related',
      check: () => undefined,
      properties: {
        'json-schema': () => ({ 'x-leyyo': { relation: { target: 'com.test.T' } } }),
      },
    });
    const Odd = defineValidator({
      fqn: 'com.test.keyword.Odd',
      message: 'Odd',
      check: () => undefined,
    });
    class Holder {
      @Field('string')
      @Pii()
      @InMachine()
      @Related()
      @Odd()
      state!: string;
    }
    const [field] = new SchemaBuilder().fields(Holder);
    testMatch.same(field?.schema, {
      type: 'string',
      enum: ['a', 'b'],
      'x-leyyo': {
        pii: true,
        stateMachine: 'com.test.M',
        relation: { target: 'com.test.T' },
        rules: [{ rule: 'com.test.keyword.Odd' }],
      },
    });
  });

  test('[doc-t177] @Widget writes x-leyyo.widget on a field and the form of a DTO on its object schema', () => {
    @Fqn('com.test.keyword.Customer')
    @Widget({ form: { sections: 'tabs', sectionList: ['main', 'address'] } })
    class CustomerDto {
      @Field('string')
      @Pii()
      @Widget({ type: 'textarea', options: { rows: 4 }, section: 'main', hint: 'Full name' })
      name!: string;
      @Field('string')
      @Widget({ section: 'address', info: 'Where invoices go' })
      city!: string;
      @Field('string')
      code!: string;
    }
    const schema = schemaOf(CustomerDto) as { $defs: Record<string, JsonSchema> };
    testMatch.like(schema.$defs['com.test.keyword.Customer'], {
      type: 'object',
      'x-leyyo': { widget: { form: { sections: 'tabs', sectionList: ['main', 'address'] } } },
      properties: {
        name: {
          'x-leyyo': {
            pii: true,
            widget: { type: 'textarea', options: { rows: 4 }, section: 'main', hint: 'Full name' },
          },
        },
        city: { 'x-leyyo': { widget: { section: 'address', info: 'Where invoices go' } } },
      },
    });
    const code = (
      schema.$defs['com.test.keyword.Customer']?.['properties'] as
        Record<string, JsonSchema> | undefined
    )?.['code'];
    assert.equal(LEYYO_KEYWORD in (code ?? {}), false);
    testMatch.same(docOf(CustomerDto, 'city').widget, {
      section: 'address',
      info: 'Where invoices go',
    });
    testMatch.same(FormLayoutItems, ['plain', 'tabs', 'accordion', 'stepper', 'anchor']);
  });

  test('[doc-t182] a widget is one of WidgetTypeItems, multi-money among them; another name is a developer error', () => {
    assert.ok(WidgetTypeItems.includes('multi-money'));
    class Price {
      @Field('number')
      @Widget({ type: 'multi-money' })
      amount!: number;
    }
    testMatch.same(docOf(Price, 'amount').widget, { type: 'multi-money' });
    assert.equal(
      testTool.codeOf(() => Widget({ type: 'rich-text' as 'text' })),
      'leyyo.doc.invalid-widget',
    );
  });

  test('[doc-t178] @Widget refuses a form on a field, field options on a class, unknown keys and layouts', () => {
    const code = 'leyyo.doc.invalid-widget';
    assert.equal(
      testTool.codeOf(() => {
        class OnField {
          @Field('string')
          @Widget({ form: { sections: 'tabs' } })
          name!: string;
        }
        return OnField;
      }),
      code,
    );
    assert.equal(
      testTool.codeOf(() => {
        @Widget({ type: 'textarea' })
        class OnClass {}
        return OnClass;
      }),
      code,
    );
    assert.equal(
      testTool.codeOf(() => Widget({ kind: 'textarea' } as unknown as { type: 'textarea' })),
      code,
    );
    assert.equal(
      testTool.codeOf(() => Widget({ form: { sections: 'columns' as 'tabs' } })),
      code,
    );
    assert.equal(
      testTool.codeOf(() =>
        Widget({ form: { sections: 'tabs', sectionList: [1] as unknown as string[] } }),
      ),
      code,
    );
  });
});
