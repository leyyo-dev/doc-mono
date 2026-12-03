import { describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { Field, Fqn, parseInput } from '@leyyo/core';
import { testMatch } from '@leyyo/core/testing';
import { Example, SchemaBuilder, sampleOf } from '@leyyo/doc';

@Fqn('com.test.sample.Address')
class AddressDto {
  @Example('Istanbul')
  @Example('Ankara')
  @Field('leyyo.core.PlainText')
  city!: string;

  @Field('leyyo.core.Integer')
  floor!: number;
}

describe('sampleOf', () => {
  test('[doc-t78] gives a plain object the input pipeline takes', () => {
    const sample = sampleOf(AddressDto);
    assert.ok(['Istanbul', 'Ankara'].includes(sample.city));
    assert.equal(Number.isInteger(sample.floor), true);
    const parsed = parseInput<AddressDto>(sample, AddressDto);
    testMatch.same([parsed.city, parsed.floor], [sample.city, sample.floor]);
  });

  test('[doc-t79] the same value on every call, by class or by FQN; random with seed random', () => {
    testMatch.same(sampleOf(AddressDto), sampleOf(AddressDto));
    testMatch.same(
      sampleOf('com.test.sample.Address', { place: 'AddressDto' }),
      sampleOf(AddressDto),
    );
    const floors = new Set(
      Array.from({ length: 10 }, () => sampleOf(AddressDto, { seed: 'random' }).floor),
    );
    assert.ok(floors.size > 1);
  });
});

@Fqn('com.test.sample.Car')
class CarDto {
  @Field("'car'")
  type = 'car' as const;
  @Field('string')
  model!: string;
}

@Fqn('com.test.sample.Truck')
class TruckDto {
  @Field("'truck'")
  type = 'truck' as const;
  @Field('number')
  load!: number;
}

describe('unions told apart', () => {
  test('[doc-t80] a union told apart by a field is oneOf with a discriminator and its mapping', () => {
    class Garage {
      @Field('com.test.sample.Car | com.test.sample.Truck')
      vehicle!: CarDto | TruckDto;
    }
    const schemas = new SchemaBuilder();
    const field = schemas.fields(Garage).find((f) => f.name === 'vehicle');
    testMatch.like(field?.schema, {
      oneOf: [{ $ref: '#/$defs/com.test.sample.Car' }, { $ref: '#/$defs/com.test.sample.Truck' }],
      discriminator: {
        propertyName: 'type',
        mapping: { car: '#/$defs/com.test.sample.Car', truck: '#/$defs/com.test.sample.Truck' },
      },
    });
  });

  test('[doc-t81] a sample of such a union is a member with its own value of the field', () => {
    class Garage {
      @Field('com.test.sample.Car | com.test.sample.Truck')
      vehicle!: CarDto | TruckDto;
    }
    for (const seed of ['a', 'b', 'c', 'd']) {
      const vehicle = sampleOf(Garage, { seed }).vehicle as unknown as Record<string, unknown>;
      assert.ok(
        (vehicle['type'] === 'car' && typeof vehicle['model'] === 'string') ||
          (vehicle['type'] === 'truck' && typeof vehicle['load'] === 'number'),
      );
    }
  });
});

@Fqn('com.test.sample.Found')
class FoundDto {
  @Field('true')
  ok = true as const;
  @Field('string')
  body!: string;
}

@Fqn('com.test.sample.Missing')
class MissingDto {
  @Field('false')
  ok = false as const;
}

@Fqn('com.test.sample.FirstShape')
class FirstShapeDto {
  @Field('1')
  version = 1 as const;
  @Field('string')
  name!: string;
}

@Fqn('com.test.sample.SecondShape')
class SecondShapeDto {
  @Field('2')
  version = 2 as const;
  @Field('string')
  title!: string;
}

describe('unions told apart by a value that is not a string', () => {
  test('[doc-t165] a boolean field gives oneOf without a discriminator; each member says its value', () => {
    class Lookup {
      @Field('com.test.sample.Found | com.test.sample.Missing')
      result!: FoundDto | MissingDto;
    }
    const schemas = new SchemaBuilder();
    const field = schemas.fields(Lookup).find((f) => f.name === 'result');
    testMatch.same(field?.schema, {
      oneOf: [
        { $ref: '#/$defs/com.test.sample.Found' },
        { $ref: '#/$defs/com.test.sample.Missing' },
      ],
    });
    testMatch.like(schemas.defs['com.test.sample.Found'], { properties: { ok: { const: true } } });
    testMatch.like(schemas.defs['com.test.sample.Missing'], {
      properties: { ok: { const: false } },
    });
  });

  test('[doc-t166] a number field gives oneOf without a discriminator; each member says its value', () => {
    class Holder {
      @Field('com.test.sample.FirstShape | com.test.sample.SecondShape')
      shape!: FirstShapeDto | SecondShapeDto;
    }
    const schemas = new SchemaBuilder();
    const field = schemas.fields(Holder).find((f) => f.name === 'shape');
    testMatch.same(field?.schema, {
      oneOf: [
        { $ref: '#/$defs/com.test.sample.FirstShape' },
        { $ref: '#/$defs/com.test.sample.SecondShape' },
      ],
    });
    testMatch.like(schemas.defs['com.test.sample.FirstShape'], {
      properties: { version: { const: 1 } },
    });
    for (const seed of ['a', 'b', 'c', 'd']) {
      const shape = sampleOf(Holder, { seed }).shape as unknown as Record<string, unknown>;
      assert.ok(
        (shape['version'] === 1 && typeof shape['name'] === 'string') ||
          (shape['version'] === 2 && typeof shape['title'] === 'string'),
      );
    }
  });
});
