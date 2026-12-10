import { describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { defineValidator, Field, Fqn } from '@leyyo/core';
import { testMatch, testTool } from '@leyyo/core/testing';
import {
  JSON_SCHEMA_DIALECT,
  SchemaBuilder,
  schemaOf,
  LEYYO_KEYWORD,
  leyyoKeyword,
} from '@leyyo/doc';

/** A machine as a field's rule gives it: its name and definition (`toJSON()` shape). */
interface Machine {
  readonly name: string;
  readonly definition: { readonly states: readonly string[] } & Record<string, unknown>;
}

/** The named properties `IsState` of `@leyyo/flow-fsm` gives; doc-mono knows only these. */
const HoldsState = defineValidator<Machine>({
  fqn: 'com.test.doc.machine.HoldsState',
  message: 'Must be a state of {{machine}}',
  properties: {
    'json-schema': (m) => ({ enum: [...m.definition.states], 'x-leyyo': { stateMachine: m.name } }),
    'state-machine': (m) => ({ name: m.name, definition: m.definition }),
  },
  check: (value, m) => (m.definition.states.includes(value as string) ? undefined : {}),
});

const orderState: Machine = {
  name: 'velo.orders.OrderState',
  definition: {
    states: ['draft', 'placed', 'shipped'],
    initial: 'draft',
    transitions: { draft: { placed: { guard: 'hasLines' } }, placed: { shipped: true } },
  },
};

describe('state machines', () => {
  test('[doc-t141] a plain JSON Schema writes the machines of its fields at its root', () => {
    @Fqn('com.test.doc.machine.Order')
    class OrderDto {
      @Field('leyyo.core.PlainText')
      id!: string;
      @HoldsState(orderState)
      @Field('leyyo.core.PlainText')
      state!: string;
    }
    const schema = schemaOf(OrderDto);
    testMatch.like(schema, {
      $schema: JSON_SCHEMA_DIALECT,
      $ref: '#/$defs/com.test.doc.machine.Order',
      $defs: {
        'com.test.doc.machine.Order': {
          properties: {
            state: {
              enum: ['draft', 'placed', 'shipped'],
              'x-leyyo': { stateMachine: 'velo.orders.OrderState' },
            },
          },
        },
      },
    });
    assert.deepEqual(leyyoKeyword.of(schema)['stateMachines'], {
      'velo.orders.OrderState': orderState.definition,
    });
    // A schema without a machine has no such keyword.
    assert.equal(LEYYO_KEYWORD in schemaOf('leyyo.core.PlainText'), false);
  });

  test('[doc-t142] two different machines under one name are refused, as two types are', () => {
    const other: Machine = {
      name: orderState.name,
      definition: { ...orderState.definition, states: ['draft', 'placed'] },
    };
    @Fqn('com.test.doc.machine.Clash')
    class ClashDto {
      @HoldsState(orderState)
      @Field('leyyo.core.PlainText')
      state!: string;
      @HoldsState(other)
      @Field('leyyo.core.PlainText')
      old!: string;
    }
    const b = new SchemaBuilder();
    testMatch.like(
      testTool.errorOf(() => b.of(ClashDto)),
      {
        code: 'leyyo.core.contract.name-clash',
        params: { contract: 'JSON Schema state machines', name: 'velo.orders.OrderState' },
      },
    );
  });
});
