import { afterEach, describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import type { AnyClass } from '@leyyo/core';
import { defineValidator, Field, Fqn, Input, Output, provider } from '@leyyo/core';
import { testMatch } from '@leyyo/core/testing';
import { LEYYO_KEYWORD, leyyoKeyword, type JsonSchema } from '@leyyo/doc';
import { OpenApiProvider } from '@leyyo/doc-openapi';
import { contract, Get, HttpApi, Post } from '@leyyo/common-http';
import { Controller, httpServer } from '@leyyo/server';

/** A machine as a field's rule gives it: its name, states and definition (`toJSON()` shape). */
interface Machine {
  readonly name: string;
  readonly definition: { readonly states: readonly string[] } & Record<string, unknown>;
}

/**
 * Says the field holds the state of a machine, through the named properties `IsState` of
 * `@leyyo/flow-fsm` gives; doc-mono knows only the properties, never the flow package.
 */
const HoldsState = defineValidator<Machine>({
  fqn: 'com.test.openapi.machine.HoldsState',
  message: 'Must be a state of {{machine}}',
  properties: {
    'json-schema': (m) => ({ enum: [...m.definition.states], 'x-leyyo': { stateMachine: m.name } }),
    'state-machine': (m) => ({ name: m.name, definition: m.definition }),
  },
  check: (value, m) => (m.definition.states.includes(value as string) ? undefined : {}),
});

const bikeState: Machine = {
  name: 'velo.fleet.BikeState',
  definition: {
    states: ['available', 'reserved', 'rented'],
    initial: 'available',
    transitions: {
      available: { reserved: { guard: 'isCharged', action: 'reserve' } },
      reserved: { rented: true, available: true },
      rented: { available: true },
    },
    events: { 'pick-up': { reserved: 'rented' } },
  },
};

const lockState: Machine = {
  name: 'velo.fleet.LockState',
  definition: {
    states: ['open', 'locked'],
    initial: 'locked',
    transitions: { open: { locked: true }, locked: { open: { guard: 'isOwner' } } },
  },
};

type Doc = Record<string, Record<string, Record<string, Record<string, unknown>>>>;

/** The document of `GET` and `POST` on `path`, `dto` in and out, without samples. */
function documentOf(path: string, dto: AnyClass): Doc {
  @HttpApi(path)
  class Api {
    @Get()
    @Output(dto)
    one(): Promise<unknown> {
      return contract(undefined);
    }

    @Post()
    @Input(dto)
    @Output(dto)
    create(input: unknown): Promise<unknown> {
      return contract(input);
    }
  }
  @Controller()
  class ApiController extends Api {}
  return OpenApiProvider.create()
    .openapi({ samples: false })
    .attach()
    .document([ApiController]) as Doc;
}

const schemasOf = (doc: Doc): Record<string, Record<string, Record<string, unknown>>> =>
  doc['components']?.['schemas'] as Record<string, Record<string, Record<string, unknown>>>;

afterEach(() => {
  httpServer.$testReset();
  provider.$testClear('http-server');
  provider.$testClear('api-doc');
  provider.$testForgetPending();
});

describe('state machines', () => {
  test('[doc-t138] a field of a machine keeps its enum, names the machine and the machine is written once under components', () => {
    @Fqn('com.test.openapi.machine.Bike')
    class BikeDto {
      @Field('leyyo.core.PlainText')
      id!: string;
      @HoldsState(bikeState)
      @Field('leyyo.core.PlainText')
      state!: string;
    }
    const doc = documentOf('/bikes', BikeDto);
    // The request and the answer are one definition here, the same on both sides.
    const bike = schemasOf(doc)['com.test.openapi.machine.Bike'];
    testMatch.like(bike?.['properties']?.['state'], {
      type: 'string',
      enum: ['available', 'reserved', 'rented'],
      'x-leyyo': { stateMachine: 'velo.fleet.BikeState' },
    });
    // The field carries the name only, never the machine.
    assert.equal(JSON.stringify(bike).includes('transitions'), false);
    assert.deepEqual(leyyoKeyword.of(doc['components'])['stateMachines'], {
      'velo.fleet.BikeState': bikeState.definition,
    });
  });

  test('[doc-t139] ten fields on one machine share one copy of it', () => {
    @Fqn('com.test.openapi.machine.Fleet')
    class FleetDto {
      @HoldsState(bikeState)
      @Field('leyyo.core.PlainText')
      s0!: string;
      @HoldsState(bikeState)
      @Field('leyyo.core.PlainText')
      s1!: string;
      @HoldsState(bikeState)
      @Field('leyyo.core.PlainText')
      s2!: string;
      @HoldsState(bikeState)
      @Field('leyyo.core.PlainText')
      s3!: string;
      @HoldsState(bikeState)
      @Field('leyyo.core.PlainText')
      s4!: string;
      @HoldsState(bikeState)
      @Field('leyyo.core.PlainText')
      s5!: string;
      @HoldsState(bikeState)
      @Field('leyyo.core.PlainText')
      s6!: string;
      @HoldsState(bikeState)
      @Field('leyyo.core.PlainText')
      s7!: string;
      @HoldsState(bikeState)
      @Field('leyyo.core.PlainText')
      s8!: string;
      @HoldsState(bikeState)
      @Field('leyyo.core.PlainText')
      s9!: string;
    }
    const doc = documentOf('/fleets', FleetDto);
    const properties = schemasOf(doc)['com.test.openapi.machine.Fleet']?.['properties'] ?? {};
    assert.equal(Object.keys(properties).length, 10);
    for (const field of Object.values(properties)) {
      assert.equal(leyyoKeyword.of(field as JsonSchema)['stateMachine'], bikeState.name);
    }
    const machines = leyyoKeyword.of(doc['components'])['stateMachines'] ?? {};
    assert.deepEqual(Object.keys(machines), ['velo.fleet.BikeState']);
    // One copy in the whole document: the transitions are written once.
    assert.equal(JSON.stringify(doc).split('"transitions"').length - 1, 1);
  });

  test('[doc-t140] two machines are written side by side, each field naming its own', () => {
    @Fqn('com.test.openapi.machine.LockedBike')
    class LockedBikeDto {
      @HoldsState(bikeState)
      @Field('leyyo.core.PlainText')
      state!: string;
      @HoldsState(lockState)
      @Field('leyyo.core.PlainText')
      lock!: string;
    }
    const doc = documentOf('/locked-bikes', LockedBikeDto);
    const properties = schemasOf(doc)['com.test.openapi.machine.LockedBike']?.['properties'];
    testMatch.like(properties, {
      state: { 'x-leyyo': { stateMachine: 'velo.fleet.BikeState' } },
      lock: { enum: ['open', 'locked'], 'x-leyyo': { stateMachine: 'velo.fleet.LockState' } },
    });
    assert.deepEqual(leyyoKeyword.of(doc['components'])['stateMachines'], {
      'velo.fleet.BikeState': bikeState.definition,
      'velo.fleet.LockState': lockState.definition,
    });
  });
  test('[doc-t149] a machine met only in an answer is written too; a document without machines has none', () => {
    @Fqn('com.test.openapi.machine.Lock')
    class LockDto {
      @HoldsState(lockState)
      @Field('leyyo.core.PlainText')
      lock!: string;
    }
    @Fqn('com.test.openapi.machine.Plain')
    class PlainDto {
      @Field('leyyo.core.PlainText')
      id!: string;
    }
    @HttpApi('/locks')
    class LockApi {
      @Get()
      @Output(LockDto)
      one(): Promise<LockDto> {
        return contract(undefined);
      }

      @Post()
      @Input(PlainDto)
      @Output(PlainDto)
      create(input: PlainDto): Promise<PlainDto> {
        return contract(input);
      }
    }
    @Controller()
    class LockController extends LockApi {}
    const doc = OpenApiProvider.create()
      .openapi({ samples: false })
      .attach()
      .document([LockController]) as Doc;
    assert.deepEqual(leyyoKeyword.of(doc['components'])['stateMachines'], {
      'velo.fleet.LockState': lockState.definition,
    });
    provider.$testClear('api-doc');
    const plain = documentOf('/plain', PlainDto);
    assert.equal(LEYYO_KEYWORD in (plain['components'] ?? {}), false);
  });
});
