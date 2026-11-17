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

  @Field('leyyo.core.Integer') floor!: number;
}

describe('[2.1] sampleOf', () => {
  test('[2.1.1] gives a plain object the input pipeline takes', () => {
    const sample = sampleOf(AddressDto);
    assert.ok(['Istanbul', 'Ankara'].includes(sample.city));
    assert.equal(Number.isInteger(sample.floor), true);
    const parsed = parseInput<AddressDto>(sample, AddressDto);
    testMatch.same([parsed.city, parsed.floor], [sample.city, sample.floor]);
  });

  test('[2.1.2] the same value on every call, by class or by FQN; random with seed random', () => {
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
  @Field("'car'") type = 'car' as const;
  @Field('string') model!: string;
}

@Fqn('com.test.sample.Truck')
class TruckDto {
  @Field("'truck'") type = 'truck' as const;
  @Field('number') load!: number;
}

describe('[2.2] unions told apart', () => {
  test('[2.2.1] a union told apart by a field is oneOf with a discriminator and its mapping', () => {
    class Garage {
      @Field('com.test.sample.Car | com.test.sample.Truck') vehicle!: CarDto | TruckDto;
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

  test('[2.2.2] a sample of such a union is a member with its own value of the field', () => {
    class Garage {
      @Field('com.test.sample.Car | com.test.sample.Truck') vehicle!: CarDto | TruckDto;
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
