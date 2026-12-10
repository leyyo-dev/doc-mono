import fs from 'node:fs';
import { describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import {
  defineLiteral,
  defineValidator,
  Dto,
  Email,
  Field,
  Fqn,
  Secret,
  type ValidatorSpec,
} from '@leyyo/core';
import { testMatch, testTool } from '@leyyo/core/testing';
import { uiFiles, uiOf, Widget, type CliRequest } from '@leyyo/doc';
import { vitestKit } from '@leyyo/test/vitest';

const limitSpec = (fqn: string, keyword: string): ValidatorSpec<number> => ({
  fqn,
  message: 'Out of range',
  check: () => undefined,
  properties: { 'json-schema': (limit) => ({ [keyword]: limit }) },
});
const Min = defineValidator<number>(limitSpec('com.test.ui.Min', 'minimum'));
const Max = defineValidator<number>(limitSpec('com.test.ui.Max', 'maximum'));
const MaxLength = defineValidator<number>(limitSpec('com.test.ui.MaxLength', 'maxLength'));
const Listed = defineValidator({
  fqn: 'com.test.ui.Listed',
  message: 'Listed',
  check: () => undefined,
  properties: {
    'json-schema': () => ({
      'x-leyyo': { list: { isSortable: true }, filter: { ops: ['eq'], isFavorite: true } },
    }),
  },
});
defineLiteral(['red', 'blue'] as const, 'com.test.ui.Color');

@Fqn('com.test.ui.Line')
@Dto()
class Line {
  @Field('leyyo.core.PlainText')
  sku!: string;
  @Field('number')
  @Min(1)
  qty!: number;
}

@Fqn('com.test.ui.Order')
@Dto()
@Widget({ form: { sections: 'tabs', sectionList: ['main', 'lines'] } })
class Order {
  @Field('leyyo.core.PlainText')
  @MaxLength(20)
  @Widget({ section: 'main', hint: 'The code on the invoice' })
  @Listed(undefined)
  code!: string;
  @Field('number | undefined')
  @Min(0)
  @Max(100)
  discount?: number;
  @Field('date')
  at!: Date;
  @Field('leyyo.core.PlainText')
  @Email()
  mail!: string;
  @Field('boolean')
  isPaid!: boolean;
  @Field('com.test.ui.Color')
  color!: string;
  @Field('com.test.ui.Color[]')
  colors!: string[];
  @Field('leyyo.core.PlainText | null')
  memo!: string | null;
  @Field('leyyo.core.PlainText')
  @Secret()
  pin!: string;
  @Field('leyyo.core.PlainText')
  @Widget({ type: 'textarea', options: { rows: 4 }, section: 'notes' })
  note!: string;
  @Field('com.test.ui.Line[]')
  @Widget({ section: 'lines' })
  lines!: Line[];
  @Field('com.test.ui.Line | undefined')
  first?: Line;
}

describe('UI descriptor', () => {
  test('[doc-t187] uiOf resolves the widget, texts, checks, values and groups of every field', () => {
    const ui = uiOf(Order);
    assert.equal(ui.formatVersion, 1);
    assert.equal(ui.name, 'com.test.ui.Order');
    assert.equal(ui.layout, 'tabs');
    testMatch.same(ui.groups, { main: { order: 0 }, lines: { order: 1 }, notes: { order: 2 } });
    testMatch.same(Object.keys(ui.properties), [
      'code',
      'discount',
      'at',
      'mail',
      'isPaid',
      'color',
      'colors',
      'memo',
      'pin',
      'note',
      'lines',
      'first',
    ]);
    const p = ui.properties;
    testMatch.same(p['code'], {
      widget: 'text',
      title: { root: 'com.test.ui.Order', key: 'property.code' },
      hint: { root: 'com.test.ui.Order', key: 'property.code#hint' },
      group: 'main',
      isRequired: true,
      rules: { minLength: 1, maxLength: 20 },
      list: { isSortable: true },
      filter: { ops: ['eq'], isFavorite: true },
    });
    testMatch.like(p['discount'], {
      widget: 'number',
      isRequired: false,
      rules: { minimum: 0, maximum: 100 },
    });
    assert.equal(p['at']?.widget, 'date-time');
    assert.equal(p['mail']?.widget, 'email');
    assert.equal(p['isPaid']?.widget, 'checkbox');
    testMatch.like(p['color'], {
      widget: 'combo',
      values: { items: ['red', 'blue'], literal: 'com.test.ui.Color' },
    });
    testMatch.like(p['colors'], {
      widget: 'multi-combo',
      values: { items: ['red', 'blue'], literal: 'com.test.ui.Color' },
    });
    testMatch.like(p['memo'], { widget: 'text', isNullable: true });
    testMatch.like(p['pin'], { widget: 'password', isWriteOnly: true });
    testMatch.like(p['note'], { widget: 'textarea', options: { rows: 4 }, group: 'notes' });
    testMatch.like(p['lines'], { widget: 'table', item: 'com.test.ui.Line', group: 'lines' });
    testMatch.like(p['first'], { widget: 'group', item: 'com.test.ui.Line', isRequired: false });
    // A DTO a field holds is described once, in defs.
    testMatch.same(Object.keys(ui.defs), ['com.test.ui.Line']);
    testMatch.like(ui.defs['com.test.ui.Line']?.properties['qty'], {
      widget: 'number',
      title: { root: 'com.test.ui.Line', key: 'property.qty' },
      rules: { minimum: 1 },
    });
    assert.equal(ui.defs['com.test.ui.Line']?.layout, 'plain');
  });

  test('[doc-t188] the hash covers the content: the same DTO, the same hash; another, another', () => {
    const first = uiOf(Order);
    assert.match(first.hash, /^[0-9a-f]{64}$/);
    assert.equal(uiOf(Order).hash, first.hash);
    assert.notEqual(uiOf(Line).hash, first.hash);
  });

  test('[doc-t189] a DTO without an FQN or a field of several types is a developer error', () => {
    @Dto()
    class Anonymous {
      @Field('leyyo.core.PlainText')
      name!: string;
    }
    assert.equal(
      testTool.codeOf(() => uiOf(Anonymous)),
      'leyyo.doc.ui-no-fqn',
    );
    @Fqn('com.test.ui.Either')
    @Dto()
    class Either {
      @Field('leyyo.core.PlainText | number')
      value!: string | number;
    }
    assert.equal(
      testTool.codeOf(() => uiOf(Either)),
      'leyyo.doc.ui-union',
    );
  });
});

describe('leyyo ui', () => {
  test('[doc-t190] the descriptors go into the types package of a monorepo, else into the project', () => {
    const mono = vitestKit.tempFolder({ 'workspaces/types/package.json': '{}' });
    assert.equal(
      uiFiles.folderOf(mono.path, undefined),
      mono.pathOf('workspaces/types/src/assets/leyyo/ui'),
    );
    const single = vitestKit.tempFolder({ 'package.json': '{}' });
    assert.equal(uiFiles.folderOf(single.path, undefined), single.pathOf('src/assets/leyyo/ui'));
    assert.equal(uiFiles.folderOf(single.path, 'out'), single.pathOf('out'));
    const files = uiFiles.filesOf([Order, Line]);
    testMatch.same([...files.keys()].sort(), [
      'com.test.ui.Line.json',
      'com.test.ui.Order.json',
      'index.json',
    ]);
    const index = JSON.parse(files.get('index.json') ?? '') as {
      items: { name: string; hash: string; file: string }[];
    };
    testMatch.same(
      index.items.map((i) => i.name),
      ['com.test.ui.Line', 'com.test.ui.Order'],
    );
    assert.equal(index.items[1]?.hash, uiOf(Order).hash);
  });

  test('[doc-t191] writes the built DTOs, removes the files of gone ones, and --check finds out-of-date ones', async () => {
    (globalThis as Record<string, unknown>)['leyyoUiLine'] = Line;
    const folder = vitestKit.tempFolder({
      'dist/line.js': 'export const Line = globalThis.leyyoUiLine;\n',
      'ui/com.test.ui.Gone.json': '{}\n',
    });
    const out = folder.pathOf('ui');
    const requestOf = (args: readonly string[]): CliRequest => ({
      command: 'ui',
      args: [...args, '--out', out],
      project: {},
      definitions: [{ kind: 'dto', name: 'Line', dir: folder.path, file: 'src/line.ts' }],
    });
    await assert.rejects(
      uiFiles.run(requestOf(['--check'])),
      testMatch.error({ code: 'leyyo.doc.ui.out-of-date' }),
    );
    await uiFiles.run(requestOf([]));
    testMatch.same(fs.readdirSync(out).sort(), ['com.test.ui.Line.json', 'index.json']);
    testMatch.same(
      JSON.parse(fs.readFileSync(folder.pathOf('ui/com.test.ui.Line.json'), 'utf8')),
      JSON.parse(JSON.stringify(uiOf(Line))),
    );
    await uiFiles.run(requestOf(['--check']));
    const missing: CliRequest = {
      ...requestOf([]),
      definitions: [{ kind: 'dto', name: 'X', dir: folder.path, file: 'src/x.ts' }],
    };
    await assert.rejects(
      uiFiles.run(missing),
      testMatch.error({ code: 'leyyo.doc.cli.not-built' }),
    );
  });
});
