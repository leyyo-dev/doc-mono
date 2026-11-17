import { describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { Field, Fqn, parseInput } from '@leyyo/core';
import { testMatch } from '@leyyo/core/testing';
import { Example, sampleOf } from '@leyyo/doc';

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
