import fs from 'node:fs';
import { describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { IsCronExpression, IsHexColor, IsLanguage, IsPassword } from '@leyyo/rule-format';
import { IsCountry, IsCurrency } from '@leyyo/caller-geo';
import { IsIsoTime, IsPhoneNumber } from '@leyyo/rule-validator';
import {
  defineLiteral,
  definePipe,
  DeveloperError,
  defineValidator,
  PartialType,
  Dto,
  Email,
  Field,
  Fqn,
  Secret,
  Transitions,
  type ValidatorSpec,
} from '@leyyo/core';
import { testMatch, testTool } from '@leyyo/core/testing';
import {
  schemaDocument,
  typeWidgets,
  uiFiles,
  uiOf,
  WIDGET_CHOICES,
  Widget,
  widgetTypes,
  type CliRequest,
  type UiOverlay,
} from '@leyyo/doc';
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
const ServerSet = defineValidator({
  fqn: 'com.test.ui.ServerSet',
  message: 'Set by the server',
  check: () => undefined,
  properties: { 'json-schema': () => ({ readOnly: true }) },
});
const InList = defineValidator({
  fqn: 'com.test.ui.InList',
  message: 'In the list',
  check: () => undefined,
  properties: { 'json-schema': () => ({ 'x-leyyo': { list: { isDefault: true } } }) },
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
  @Widget({ section: 'main', hint: true })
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
  @Widget({ type: 'textarea', options: { minRows: 4 }, section: 'notes' })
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
    const title = (key: string): { root: string; key: string } => ({
      root: 'com.test.ui.Order',
      key,
    });
    testMatch.same(ui.groups, {
      main: { title: title('section.main'), order: 0 },
      lines: { title: title('section.lines'), order: 1 },
      notes: { title: title('section.notes'), order: 2 },
    });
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
      widgets: WIDGET_CHOICES.text,
      title: { root: 'com.test.ui.Order', key: 'property.code' },
      hint: { root: 'com.test.ui.Order', key: 'property.code#hint' },
      group: 'main',
      isRequired: true,
      valueType: 'string',
      rules: { minLength: 1, maxLength: 20 },
      list: { isSortable: true },
      filter: { ops: ['eq'], isFavorite: true },
      modes: { create: 'editable', edit: 'editable', view: 'read-only', clone: 'editable' },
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
    testMatch.like(p['note'], {
      widget: 'textarea',
      widgets: ['textarea'],
      options: { minRows: 4 },
      group: 'notes',
    });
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

@Fqn('com.test.ui.Account')
@Dto()
@Widget({
  form: {
    sections: 'tabs',
    sectionList: ['main', 'contact', 'phones', 'address'],
    groups: { phones: { parent: 'contact' }, address: { parent: 'contact', layout: 'accordion' } },
  },
})
class Account {
  @Field('leyyo.core.PlainText')
  @ServerSet(undefined)
  id!: string;
  @Field('leyyo.core.PlainText')
  @InList(undefined)
  @Widget({ section: 'main', placeholder: true, modes: { edit: 'read-only' } })
  name!: string;
  @Field('leyyo.core.PlainText')
  @InList(undefined)
  @Widget({ section: 'phones' })
  phone!: string;
  @Field('leyyo.core.PlainText')
  @InList(undefined)
  @Widget({ section: 'address' })
  city!: string;
  @Field('leyyo.core.PlainText')
  @Secret()
  pin!: string;
}

describe('UI descriptor: modes, cards and sections', () => {
  test('[doc-t192] each mode is resolved from the schema, @Widget({ modes }) over it; placeholder is a key', () => {
    const p = uiOf(Account).properties;
    testMatch.same(p['id']?.modes, {
      create: 'hidden',
      edit: 'read-only',
      view: 'read-only',
      clone: 'hidden',
    });
    testMatch.same(p['name']?.modes, {
      create: 'editable',
      edit: 'read-only',
      view: 'read-only',
      clone: 'editable',
    });
    testMatch.same(p['pin']?.modes, {
      create: 'editable',
      edit: 'editable',
      view: 'hidden',
      clone: 'editable',
    });
    testMatch.same(p['name']?.placeholder, {
      root: 'com.test.ui.Account',
      key: 'property.name#placeholder',
    });
    assert.equal(p['name']?.hint, undefined);
  });

  test('[doc-t193] the card takes the places @Widget gives, else the default columns of the list; sections nest', () => {
    const ui = uiOf(Account);
    testMatch.same(
      Object.entries(ui.properties).map(([f, p]) => [f, p.card]),
      [
        ['id', undefined],
        ['name', 'title'],
        ['phone', 'subtitle'],
        ['city', 'body'],
        ['pin', undefined],
      ],
    );
    @Fqn('com.test.ui.Badge')
    @Dto()
    class Badge {
      @Field('leyyo.core.PlainText')
      @InList(undefined)
      name!: string;
      @Field('leyyo.core.PlainText')
      @Widget({ card: 'badge' })
      state!: string;
    }
    const badge = uiOf(Badge).properties;
    assert.equal(badge['name']?.card, undefined);
    assert.equal(badge['state']?.card, 'badge');
    const title = (key: string): { root: string; key: string } => ({
      root: 'com.test.ui.Account',
      key: `section.${key}`,
    });
    testMatch.same(ui.groups, {
      main: { title: title('main'), order: 0 },
      contact: { title: title('contact'), order: 1, layout: 'plain' },
      phones: { title: title('phones'), order: 0, parent: 'contact' },
      address: { title: title('address'), order: 1, parent: 'contact', layout: 'accordion' },
    });
  });

  test('[doc-t194] @Widget refuses a text instead of true, an unknown mode, access or card place, and a wrong section tree', () => {
    const refused = (options: Record<string, unknown>): string | undefined =>
      testTool.codeOf(() => Widget(options));
    assert.equal(refused({ hint: 'A text' }), 'leyyo.doc.invalid-widget');
    assert.equal(refused({ modes: { list: 'hidden' } }), 'leyyo.doc.invalid-widget');
    assert.equal(refused({ modes: { edit: 'locked' } }), 'leyyo.doc.invalid-widget');
    assert.equal(refused({ card: 'footer' }), 'leyyo.doc.invalid-widget');
    const form = (groups: Record<string, unknown>): Record<string, unknown> => ({
      form: { sections: 'tabs', sectionList: ['a'], groups },
    });
    assert.equal(refused(form({ b: { parent: 'missing' } })), 'leyyo.doc.invalid-widget');
    assert.equal(
      refused(form({ b: { parent: 'c' }, c: { parent: 'b' } })),
      'leyyo.doc.invalid-widget',
    );
    assert.equal(refused(form({ b: { layout: 'grid' } })), 'leyyo.doc.invalid-widget');
    assert.equal(refused(form({ b: { parent: 'a', layout: 'stepper' } })), undefined);
    assert.equal(refused({ hint: true, info: true, placeholder: true, card: 'title' }), undefined);
  });
});

const NamedWidgets = defineValidator({
  fqn: 'com.test.ui.NamedWidgets',
  message: 'Named widgets',
  check: () => undefined,
  properties: { 'json-schema': () => ({ 'x-leyyo': { widgets: ['color', 'text'] } }) },
});
defineLiteral(['try', 'eur'] as const, 'com.test.ui.Money');
typeWidgets.define('com.test.ui.Money', ['currency', 'combo']);

@Fqn('com.test.ui.Price')
@Dto()
class Price {
  @Field('com.test.ui.Money')
  money!: string;
  @Field('leyyo.core.PlainText')
  @NamedWidgets(undefined)
  shade!: string;
  @Field('boolean')
  isOn!: boolean;
}

@Fqn('com.test.ui.CheckedTexts')
@Dto()
class CheckedTexts {
  @Field('leyyo.core.PlainText')
  @IsPhoneNumber()
  phone!: string;
  @Field('leyyo.core.PlainText')
  @IsCountry()
  country!: string;
  @Field('leyyo.core.PlainText')
  @IsCountry({ code: 'alpha-3' })
  country3!: string;
  @Field('leyyo.core.PlainText')
  @IsCurrency()
  currency!: string;
  @Field('leyyo.core.PlainText')
  @IsCurrency({ code: 'numeric' })
  currencyNumber!: string;
  @Field('leyyo.core.PlainText')
  @IsLanguage()
  language!: string;
  @Field('leyyo.core.PlainText')
  @IsHexColor()
  color!: string;
  @Field('leyyo.core.PlainText')
  @IsCronExpression()
  schedule!: string;
  @Field('leyyo.core.PlainText | null')
  @IsIsoTime()
  opensAt!: string | null;
  @Field('leyyo.core.PlainText')
  @IsPassword()
  password!: string;
  @Field('leyyo.core.PlainText[]')
  @IsCountry.items()
  countries!: string[];
  @Field('leyyo.core.PlainText')
  @IsCountry()
  @Widget({ type: 'textarea' })
  fixed!: string;
  // A rule written as the type of the field.
  @Field('leyyo.core.TimeZone | null')
  zone!: string | null;
  @Field('leyyo.caller.IsCountry')
  home!: string;
  @Field("leyyo.caller.IsCountry<{ code: 'alpha-3' }>")
  home3!: string;
  @Field('leyyo.rule.IsPassword')
  pin!: string;
}

/** The overlay of Account, valid, with what a test adds. */
const overlayOf = (extra: Record<string, unknown> = {}): UiOverlay => ({
  formatVersion: 1,
  name: 'com.test.ui.Account',
  ...extra,
});

describe('UI descriptor: widgets and overlays', () => {
  test('[doc-t195] the widgets of a field: the DTO fixes one, else its validators or its type name them, else its kind', () => {
    const p = uiOf(Price).properties;
    testMatch.like(p['money'], { widget: 'currency', widgets: ['currency', 'combo'] });
    testMatch.like(p['shade'], { widget: 'color', widgets: ['color', 'text'] });
    testMatch.like(p['isOn'], { widget: 'checkbox', widgets: WIDGET_CHOICES.boolean });
    assert.equal(
      testTool.codeOf(() => {
        typeWidgets.define('com.test.ui.Wrong', ['dial' as never]);
      }),
      'leyyo.doc.invalid-widget',
    );
  });

  test('[doc-t259] a text a leyyo rule checks takes the widget of the rule, the others of a text after it; a password only its own', () => {
    const p = uiOf(CheckedTexts).properties;
    const widgetOf = (field: string): unknown => p[field]?.widget;
    testMatch.same(Object.fromEntries(Object.keys(p).map((field) => [field, widgetOf(field)])), {
      phone: 'phone',
      country: 'country',
      country3: 'text',
      currency: 'currency',
      currencyNumber: 'text',
      language: 'language',
      color: 'color',
      schedule: 'cron',
      opensAt: 'time',
      password: 'password',
      countries: 'tags',
      fixed: 'textarea',
      zone: 'time-zone',
      home: 'country',
      home3: 'text',
      pin: 'password',
    });
    testMatch.same(p['password']?.widgets, ['password']);
    testMatch.same(p['country']?.widgets, [
      'country',
      ...WIDGET_CHOICES.text.filter((w) => w !== 'country'),
    ]);
  });

  test('[doc-t196] an overlay changes how the DTO is shown: widgets, groups, order, texts, list, card, narrower modes', () => {
    const base = uiOf(Account);
    const ui = uiOf(Account, {
      overlays: {
        'com.test.ui.Account': overlayOf({
          layout: 'stepper',
          order: ['city', 'gone'],
          groups: {
            address: { order: 0, title: { root: 'com.test.ui.Account', key: 'section.where' } },
            extra: { parent: 'main' },
          },
          properties: {
            name: { widget: 'textarea', group: 'extra', placeholder: null, card: 'badge' },
            phone: { group: null, list: { isDefault: false }, hint: { root: 'x', key: 'y' } },
            pin: { modes: { edit: 'hidden' } },
            gone: { widget: 'text' },
          },
        }),
      },
    });
    assert.notEqual(ui.hash, base.hash);
    assert.equal(ui.layout, 'stepper');
    testMatch.same(Object.keys(ui.properties), ['city', 'id', 'name', 'phone', 'pin']);
    const p = ui.properties;
    testMatch.like(p['name'], { widget: 'textarea', group: 'extra', card: 'badge' });
    assert.equal(p['name']?.placeholder, undefined);
    assert.equal(p['phone']?.group, undefined);
    assert.equal(p['phone']?.list, undefined);
    testMatch.same(p['phone']?.hint, { root: 'x', key: 'y' });
    assert.equal(p['pin']?.modes.edit, 'hidden');
    testMatch.same(p['name']?.rules, base.properties['name']?.rules);
    testMatch.like(ui.groups, {
      address: { order: 0, parent: 'contact', title: { key: 'section.where' } },
      phones: { order: 1, parent: 'contact' },
      extra: { order: 0, parent: 'main' },
      main: { layout: 'plain' },
    });
  });

  test('[doc-t197] an overlay that changes what the DTO is, widens a mode or picks a widget the field does not allow is refused', () => {
    const refused = (extra: Record<string, unknown>): string | undefined =>
      testTool.codeOf(() =>
        uiOf(Account, { overlays: { 'com.test.ui.Account': overlayOf(extra) } }),
      );
    const code = 'leyyo.doc.ui-overlay';
    assert.equal(refused({ properties: { name: { isRequired: false } } }), code);
    assert.equal(refused({ properties: { name: { rules: { maxLength: 9 } } } }), code);
    assert.equal(refused({ properties: { name: { list: { isSortable: true } } } }), code);
    assert.equal(refused({ properties: { name: { widget: 'checkbox' } } }), code);
    assert.equal(refused({ properties: { id: { modes: { create: 'editable' } } } }), code);
    assert.equal(refused({ properties: { name: { card: 'footer' } } }), code);
    assert.equal(refused({ fields: [] }), code);
    assert.equal(refused({ name: 'com.test.ui.Other' }), code);
    assert.equal(refused({ formatVersion: 2 }), code);
    assert.equal(refused({ groups: { a: { parent: 'missing' } } }), code);
    assert.equal(refused({ groups: { contact: { parent: 'phones' } } }), code);
    assert.equal(refused({ groups: { main: { order: -1 } } }), code);
    assert.equal(refused({}), undefined);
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
      'ui/index.json': JSON.stringify({
        formatVersion: 1,
        items: [{ name: 'com.test.ui.Gone', hash: 'x', file: 'com.test.ui.Gone.json' }],
      }),
    });
    const out = folder.pathOf('ui');
    const requestOf = (options: CliRequest['options']): CliRequest => ({
      contract: 1,
      command: 'ui',
      words: [],
      options: { ...options, out },
      project: {},
      definitions: [{ kind: 'dto', name: 'Line', dir: folder.path, file: 'src/line.ts' }],
    });
    await assert.rejects(
      uiFiles.run(requestOf({ check: true })),
      testMatch.error({ code: 'leyyo.doc.ui.out-of-date' }),
    );
    await uiFiles.run(requestOf({}));
    testMatch.same(fs.readdirSync(out).sort(), ['com.test.ui.Line.json', 'index.json']);
    testMatch.same(
      JSON.parse(fs.readFileSync(folder.pathOf('ui/com.test.ui.Line.json'), 'utf8')),
      JSON.parse(JSON.stringify(uiOf(Line))),
    );
    await uiFiles.run(requestOf({ check: true }));
    const missing: CliRequest = {
      ...requestOf({}),
      definitions: [{ kind: 'dto', name: 'X', dir: folder.path, file: 'src/x.ts' }],
    };
    await assert.rejects(
      uiFiles.run(missing),
      testMatch.error({ code: 'leyyo.doc.cli.not-built' }),
    );
  });
});

describe('leyyo ui: files of others in the folder', () => {
  test('[doc-t254] a .json the command did not write stays and is no difference for --check', async () => {
    (globalThis as Record<string, unknown>)['leyyoUiLine'] = Line;
    const folder = vitestKit.tempFolder({
      'dist/line.js': 'export const Line = globalThis.leyyoUiLine;\n',
      'package.json': '{ "name": "mine" }\n',
      'odd.json/keep.txt': 'x',
    });
    const requestOf = (options: CliRequest['options']): CliRequest => ({
      contract: 1,
      command: 'ui',
      words: [],
      options: { ...options, out: folder.path },
      project: {},
      definitions: [{ kind: 'dto', name: 'Line', dir: folder.path, file: 'src/line.ts' }],
    });
    await uiFiles.run(requestOf({}));
    await uiFiles.run(requestOf({}));
    await uiFiles.run(requestOf({ check: true }));
    assert.equal(fs.readFileSync(folder.pathOf('package.json'), 'utf8'), '{ "name": "mine" }\n');
    assert.ok(fs.existsSync(folder.pathOf('odd.json/keep.txt')));
    assert.ok(fs.existsSync(folder.pathOf('com.test.ui.Line.json')));
  });

  test('[doc-t255] an index.json of something else is never replaced', async () => {
    (globalThis as Record<string, unknown>)['leyyoUiLine'] = Line;
    const folder = vitestKit.tempFolder({
      'dist/line.js': 'export const Line = globalThis.leyyoUiLine;\n',
      'index.json': '{ "mine": true }\n',
    });
    await assert.rejects(
      uiFiles.run({
        contract: 1,
        command: 'ui',
        words: [],
        options: { out: folder.path },
        project: {},
        definitions: [{ kind: 'dto', name: 'Line', dir: folder.path, file: 'src/line.ts' }],
      }),
      testMatch.error({ code: 'leyyo.doc.ui.foreign-index' }),
    );
    assert.equal(fs.readFileSync(folder.pathOf('index.json'), 'utf8'), '{ "mine": true }\n');
  });
});

describe('leyyo ui: overlays', () => {
  test('[doc-t198] leyyo ui reads the overlays next to the DTOs and puts them on; a file of another DTO is refused', async () => {
    (globalThis as Record<string, unknown>)['leyyoUiLine'] = Line;
    const folder = vitestKit.tempFolder({
      'dist/line.js': 'export const Line = globalThis.leyyoUiLine;\n',
      'src/assets/leyyo/ui-overlay/com.test.ui.Line.json': JSON.stringify({
        formatVersion: 1,
        name: 'com.test.ui.Line',
        properties: { qty: { widget: 'slider' } },
      }),
    });
    const overlays = uiFiles.overlaysOf([folder.path]);
    testMatch.same(Object.keys(overlays), ['com.test.ui.Line']);
    const out = folder.pathOf('ui');
    await uiFiles.run({
      contract: 1,
      command: 'ui',
      words: [],
      options: { out },
      project: {},
      definitions: [{ kind: 'dto', name: 'Line', dir: folder.path, file: 'src/line.ts' }],
    });
    const written = JSON.parse(
      fs.readFileSync(folder.pathOf('ui/com.test.ui.Line.json'), 'utf8'),
    ) as { properties: { qty: { widget: string } } };
    assert.equal(written.properties.qty.widget, 'slider');
    folder.write({
      'src/assets/leyyo/ui-overlay/com.test.ui.Other.json': JSON.stringify({
        formatVersion: 1,
        name: 'com.test.ui.Line',
      }),
    });
    assert.equal(
      testTool.codeOf(() => uiFiles.overlaysOf([folder.path])),
      'leyyo.doc.ui-overlay',
    );
  });
});

describe('defaults', () => {
  const UiDefault = definePipe<unknown>({
    fqn: 'com.test.ui.Default',
    isDefault: true,
    mode: 'beforeCast',
    transform: (value, fallback) => value ?? fallback,
  });

  @Fqn('com.test.ui.Defaulted')
  @Dto()
  class Defaulted {
    @UiDefault(5)
    @Field('number')
    count!: number;
    @UiDefault(new Date(Date.UTC(2026, 0, 2)))
    @Field('date')
    since!: Date;
    @UiDefault(new Map([['a', 1]]))
    @Field('unknown')
    map!: unknown;
    @Field('string')
    status = 'draft';
    @Field('string[]')
    tags: string[] = ['a'];
    @Field('string')
    token = Math.random().toString(36);
    @Field('date')
    createdAt = new Date();
    @Field('string')
    name!: string;
  }

  @Fqn('com.test.ui.DefaultedPatch')
  @Dto()
  class DefaultedPatch extends PartialType(Defaulted) {}

  test('[doc-t210] a default comes from the default pipes, else a fixed initializer, as JSON; a partial DTO has none', () => {
    const { properties } = uiOf(Defaulted);
    const defaults = Object.fromEntries(
      Object.entries(properties).map(([name, p]) => [name, p.default]),
    );
    testMatch.same(defaults, {
      count: 5,
      since: '2026-01-02T00:00:00.000Z',
      // JSON cannot hold a map; a value made per record is no default.
      map: undefined,
      status: 'draft',
      tags: ['a'],
      token: undefined,
      createdAt: undefined,
      name: undefined,
    });
    const patch = uiOf(DefaultedPatch);
    assert.ok(Object.values(patch.properties).every((p) => p.default === undefined));
  });
});

describe('transitions', () => {
  @Fqn('com.test.ui.Ticket')
  @Dto()
  class Ticket {
    @Transitions({ open: ['closed'], closed: ['open'] })
    @Field('string')
    status!: string;
    @Field('string')
    title!: string;
  }

  test('[doc-t211] a field with @Transitions gives its map to the descriptor as it is', () => {
    const { properties } = uiOf(Ticket);
    testMatch.same(properties['status']?.transitions, { open: ['closed'], closed: ['open'] });
    assert.equal(properties['title']?.transitions, undefined);
  });
});

describe('relations and conditions', () => {
  const Related = defineValidator({
    fqn: 'com.test.ui.Related',
    message: 'A relation',
    check: () => undefined,
    properties: {
      'json-schema': () => ({
        'x-leyyo': {
          relation: { target: 'com.test.ui.Brand', kind: 'many-to-one', role: 'peer' },
        },
      }),
    },
  });

  test('[doc-t212] a relation field gives its target, kind and role', () => {
    @Fqn('com.test.ui.Bike')
    @Dto()
    class Bike {
      @Related()
      @Field('string')
      brand!: string;
      @Field('string')
      name!: string;
    }
    const { properties } = uiOf(Bike);
    testMatch.same(properties['brand']?.relation, {
      target: 'com.test.ui.Brand',
      kind: 'many-to-one',
      role: 'peer',
    });
    assert.equal(properties['brand']?.widget, 'ref');
    assert.equal(properties['name']?.relation, undefined);
  });

  test('[doc-t213] isKept keeps a field without showing it; showIf shows one by another field, which must exist', () => {
    @Fqn('com.test.ui.Customer')
    @Dto()
    class Customer {
      @Field('string')
      kind!: string;
      @Widget({ showIf: { field: 'kind', values: ['company'] } })
      @Field('string')
      taxNumber?: string;
      @Widget({ showIf: { field: 'kind' } })
      @Field('string')
      note?: string;
      @Widget({ isKept: true })
      @Field('string')
      externalId?: string;
    }
    const { properties } = uiOf(Customer);
    testMatch.same(properties['taxNumber']?.showIf, { field: 'kind', values: ['company'] });
    testMatch.same(properties['note']?.showIf, { field: 'kind' });
    assert.equal(properties['externalId']?.isKept, true);
    testMatch.same(properties['externalId'].modes, {
      create: 'hidden',
      edit: 'hidden',
      view: 'hidden',
      clone: 'hidden',
    });
    assert.equal(properties['kind']?.isKept, undefined);

    @Fqn('com.test.ui.Lonely')
    @Dto()
    class Lonely {
      @Widget({ showIf: { field: 'missing' } })
      @Field('string')
      note?: string;
    }
    const error = testTool.errorOf(() => uiOf(Lonely));
    assert.ok(error instanceof DeveloperError);
    assert.equal(error.code, 'leyyo.doc.ui-show-if');
    assert.throws(() => Widget({ showIf: { field: 'kind', values: [{}] } } as never));
    assert.throws(() => Widget({ isKept: false } as never));
  });

  test('[doc-t225] isDerived shows a computed field only in view and the list; modes still set a mode; with isKept or write-only it fails', () => {
    @Fqn('com.test.ui.Invoice')
    @Dto()
    class Invoice {
      @Widget({ isDerived: true })
      @Field('leyyo.core.Integer')
      lineCount!: number;
      @Widget({ isDerived: true, modes: { edit: 'read-only' } })
      @Field('number')
      total!: number;
    }
    const { properties } = uiOf(Invoice);
    testMatch.like(properties['lineCount'], { isDerived: true, isReadOnly: true });
    testMatch.same(properties['lineCount']?.modes, {
      create: 'hidden',
      edit: 'hidden',
      view: 'read-only',
      clone: 'hidden',
    });
    assert.equal(properties['total']?.modes.edit, 'read-only');

    @Fqn('com.test.ui.Secretive')
    @Dto()
    class Secretive {
      @Widget({ isDerived: true })
      @Field('leyyo.core.PlainText')
      @Secret()
      pin!: string;
    }
    const error = testTool.errorOf(() => uiOf(Secretive));
    assert.ok(error instanceof DeveloperError);
    assert.equal(error.code, 'leyyo.doc.ui-derived');
    assert.throws(() => Widget({ isDerived: true, isKept: true }), DeveloperError);
    assert.throws(() => Widget({ isDerived: false } as never), DeveloperError);
  });
});

describe('rules and pipes without keywords', () => {
  const MaxWords = defineValidator<number>({
    fqn: 'com.test.ui.MaxWords',
    message: 'Too many words',
    check: () => undefined,
  });
  const Squash = definePipe({
    fqn: 'com.test.ui.Squash',
    mode: 'beforeValidate',
    transform: (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ') : value),
  });
  const Shorten = definePipe<number>({
    fqn: 'com.test.ui.Shorten',
    mode: 'response',
    transform: (value, max) => (typeof value === 'string' ? value.slice(0, max) : value),
  });

  test('[doc-t214] a field gives the rules and the pipes of the way in that JSON Schema cannot say', () => {
    @Fqn('com.test.ui.Remark')
    @Dto()
    class Remark {
      @MaxWords(3)
      @Squash()
      @Shorten(20)
      @Field('string')
      text!: string;
      @Field('string')
      plain!: string;
    }
    const { properties } = uiOf(Remark);
    testMatch.same(properties['text']?.validators, [{ rule: 'com.test.ui.MaxWords', options: 3 }]);
    testMatch.same(properties['text']?.pipes, [
      { pipe: 'com.test.ui.Squash', mode: 'beforeValidate' },
    ]);
    assert.equal(properties['plain']?.validators, undefined);
    assert.equal(properties['plain']?.pipes, undefined);
  });
});

describe('widget options', () => {
  test('[doc-t215] @Widget takes only the options its widget reads; uiOf checks those of a widget the type gives', () => {
    @Fqn('com.test.ui.Article')
    @Dto()
    class Article {
      @Widget({ type: 'code', options: { language: 'yaml', minLines: 4 } })
      @Field('string')
      body!: string;
      @Widget({ type: 'textarea', options: { minRows: 2, showCount: true } })
      @Field('string')
      summary!: string;
    }
    const { properties } = uiOf(Article);
    testMatch.same(properties['body']?.options, { language: 'yaml', minLines: 4 });
    testMatch.same(properties['summary']?.options, { minRows: 2, showCount: true });

    const refused = testTool.errorOf(() =>
      Widget({ type: 'textarea', options: { rows: 4 } } as never),
    );
    assert.ok(refused instanceof DeveloperError);
    assert.equal(refused.code, 'leyyo.doc.invalid-widget');
    assert.match(refused.message, /reads no option rows/);
    assert.throws(() => Widget({ type: 'color', options: { alpha: true } } as never));

    @Fqn('com.test.ui.Counter')
    @Dto()
    class Counter {
      @Widget({ options: { step: 5, unit: 'kg' } })
      @Field('leyyo.core.Integer')
      weight!: number;
    }
    testMatch.same(uiOf(Counter).properties['weight']?.options, { step: 5, unit: 'kg' });

    @Fqn('com.test.ui.Bad')
    @Dto()
    class Bad {
      @Widget({ options: { rows: 4 } })
      @Field('string')
      note!: string;
    }
    const error = testTool.errorOf(() => uiOf(Bad));
    assert.ok(error instanceof DeveloperError);
    assert.equal(error.code, 'leyyo.doc.ui-widget-options');
  });
});

describe('value types and deprecated values', () => {
  test('[doc-t264] an added widget goes to the descriptor with its options and the widget of leyyo to fall back to', () => {
    widgetTypes.define('acme.rating', ['max', 'icon']);
    widgetTypes.define('acme.rating', ['icon', 'max']);
    widgetTypes.define('acme.pin-pad');
    @Fqn('com.test.ui.Review')
    @Dto()
    class Review {
      @Widget({ type: 'acme.rating', options: { max: 5 } })
      @Field('number')
      score!: number;
      @Widget({ type: 'acme.pin-pad' })
      @IsPassword()
      @Field('string')
      pin!: string;
      @Widget({ type: 'textarea' })
      @Field('string')
      note!: string;
    }
    const { properties } = uiOf(Review);
    testMatch.like(properties['score'], {
      widget: 'acme.rating',
      widgets: ['acme.rating'],
      fallbackWidget: 'number',
      options: { max: 5 },
    });
    // A password never falls back to a box that shows it.
    assert.equal(properties['pin']?.fallbackWidget, 'password');
    assert.equal('fallbackWidget' in (properties['note'] ?? {}), false);
    testMatch.same(widgetTypes.optionsOf('acme.rating'), ['icon', 'max']);
    assert.ok(widgetTypes.has('acme.rating') && widgetTypes.has('text'));
    assert.equal(widgetTypes.isOwn('acme.rating'), false);
  });

  test('[doc-t265] a widget not defined, a name without a namespace or of leyyo, another option and a second definition with others are refused', () => {
    const code = 'leyyo.doc.invalid-widget';
    widgetTypes.define('acme.dial', ['step']);
    const wrong: (() => unknown)[] = [
      () => Widget({ type: 'acme.unknown' }),
      () => Widget({ type: 'acme.dial', options: { size: 1 } }),
      () => {
        widgetTypes.define('acme.dial', ['size']);
      },
      ...['dial', 'leyyo.dial', 'Acme.dial', 'acme.', 'acme.my_dial'].map((name) => () => {
        widgetTypes.define(name as 'acme.dial');
      }),
    ];
    for (const run of wrong) {
      assert.equal(testTool.codeOf(run), code, String(run));
    }
  });

  test('[doc-t266] a type and a rule may name an added widget; a rule that names an unknown one is refused', () => {
    widgetTypes.define('acme.swatch');
    typeWidgets.define('com.test.ui.Paint', ['acme.swatch', 'color']);
    const named = (widget: string) =>
      defineValidator({
        fqn: `com.test.ui.Names.${widget}`,
        message: 'Names a widget',
        check: () => undefined,
        properties: { 'json-schema': () => ({ 'x-leyyo': { widgets: [widget] } }) },
      });
    const Swatch = named('acme.swatch');
    const Missing = named('acme.missing');
    @Fqn('com.test.ui.Wall')
    @Dto()
    class Wall {
      @Swatch()
      @Field('string')
      shade!: string;
    }
    testMatch.like(uiOf(Wall).properties['shade'], {
      widget: 'acme.swatch',
      fallbackWidget: 'text',
    });
    testMatch.same(typeWidgets.of('com.test.ui.Paint'), ['acme.swatch', 'color']);
    @Fqn('com.test.ui.Fence')
    @Dto()
    class Fence {
      @Missing()
      @Field('string')
      shade!: string;
    }
    assert.equal(
      testTool.codeOf(() => uiOf(Fence)),
      'leyyo.doc.invalid-widget',
    );
  });

  test('[doc-t267] an overlay may pick an added widget of the field; the fallback is the widget it had', () => {
    widgetTypes.define('acme.stars');
    const Stars = defineValidator({
      fqn: 'com.test.ui.Stars',
      message: 'Stars',
      check: () => undefined,
      properties: { 'json-schema': () => ({ 'x-leyyo': { widgets: ['slider', 'acme.stars'] } }) },
    });
    @Fqn('com.test.ui.Hotel')
    @Dto()
    class Hotel {
      @Stars()
      @Field('number')
      stars!: number;
    }
    const pick = (widget: 'acme.stars' | 'slider') =>
      uiOf(Hotel, {
        overlays: {
          'com.test.ui.Hotel': {
            formatVersion: 1,
            name: 'com.test.ui.Hotel',
            properties: { stars: { widget } },
          },
        },
      }).properties['stars'];
    testMatch.like(pick('acme.stars'), { widget: 'acme.stars', fallbackWidget: 'slider' });
    assert.equal(pick('slider')?.fallbackWidget, undefined);
  });

  test('[doc-t216] every property gives its JSON value type, and a literal its deprecated values', () => {
    const items = ['open', 'old-open', 'closed'] as const;
    defineLiteral(items, 'com.test.ui.Stage', {
      deprecated: { 'old-open': { since: '2.4', removeIn: '3.0', use: 'open' } },
    });
    @Fqn('com.test.ui.Typed')
    @Dto()
    class Typed {
      @Field('com.test.ui.Stage')
      stage!: string;
      @Field('com.test.ui.Stage[]')
      stages!: string[];
      @Field('leyyo.core.Integer')
      count!: number;
      @Field('number | null')
      ratio!: number | null;
      @Field('unknown')
      data!: unknown;
    }
    const p = uiOf(Typed).properties;
    testMatch.same(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.valueType])), {
      stage: 'string',
      stages: 'array',
      count: 'integer',
      ratio: 'number',
      data: 'object',
    });
    const deprecated = [{ value: 'old-open', since: '2.4', removeIn: '3.0', use: 'open' }];
    testMatch.same(p['stage']?.deprecatedValues, deprecated);
    testMatch.same(p['stages']?.deprecatedValues, deprecated);
    assert.equal(p['count']?.deprecatedValues, undefined);
    const order = uiOf(Order).properties;
    testMatch.same(Object.fromEntries(Object.entries(order).map(([k, v]) => [k, v.valueType])), {
      code: 'string',
      discount: 'number',
      at: 'string',
      mail: 'string',
      isPaid: 'boolean',
      color: 'string',
      colors: 'array',
      memo: 'string',
      pin: 'string',
      note: 'string',
      lines: 'array',
      first: 'object',
    });
  });
});

describe('descriptions', () => {
  test('[doc-t217] a DTO and a field that ask for a description get its text key', () => {
    @Fqn('com.test.ui.Described')
    @Dto()
    @Widget({ form: { sections: 'plain', description: true } })
    class Described {
      @Widget({ description: true })
      @Field('string')
      name!: string;
      @Field('string')
      plain!: string;
    }
    const ui = uiOf(Described);
    testMatch.same(ui.description, { root: 'com.test.ui.Described', key: 'meta.description' });
    testMatch.same(ui.properties['name']?.description, {
      root: 'com.test.ui.Described',
      key: 'property.name#description',
    });
    assert.equal(ui.properties['plain']?.description, undefined);
    assert.equal(uiOf(Line).description, undefined);
    assert.throws(() => Widget({ description: 'Name' } as never));
    assert.throws(() => Widget({ form: { sections: 'plain', description: 'x' } } as never));
  });
});

describe('file fields', () => {
  test('[doc-t218] a wrapped file names the DTO of its custom values, described in defs', () => {
    @Fqn('com.test.ui.Caption')
    @Dto()
    class Caption {
      @Field('string')
      text!: string;
    }
    const AsFile = defineValidator<{ custom?: string; isMany?: boolean }>({
      fqn: 'com.test.ui.AsFile',
      message: 'Is a file',
      check: () => undefined,
      properties: {
        'json-schema': (o) => ({
          'x-leyyo': {
            widgets: [o.isMany === true ? 'multi-file' : 'file'],
            file: { isWrapped: true, ...(o.custom === undefined ? {} : { custom: o.custom }) },
          },
        }),
      },
    });
    @Fqn('com.test.ui.Manual')
    @Dto()
    class Manual {
      @AsFile({ custom: 'com.test.ui.Caption' })
      @Field('object')
      cover!: unknown;
      @AsFile({ isMany: true })
      @Field('object[]')
      pages!: unknown[];
    }
    const ui = uiOf(Manual);
    testMatch.like(ui.properties['cover'], { widget: 'file', fileFields: 'com.test.ui.Caption' });
    testMatch.like(ui.properties['pages'], { widget: 'multi-file' });
    assert.equal(ui.properties['pages']?.fileFields, undefined);
    testMatch.like(ui.defs['com.test.ui.Caption']?.properties['text'], { widget: 'text' });
    assert.equal(Caption.name, 'Caption');

    @Fqn('com.test.ui.Broken')
    @Dto()
    class Broken {
      @AsFile({ custom: 'com.test.ui.Nowhere' })
      @Field('object')
      cover!: unknown;
    }
    const error = testTool.errorOf(() => uiOf(Broken));
    assert.ok(error instanceof DeveloperError);
    assert.equal(error.code, 'leyyo.doc.ui-file-fields');
  });
});

describe('leyyo sync schema', () => {
  test('[doc-t263] writes one definition by FQN: the kind and the schema with the fields of both sides, a class without an FQN left out; an unbuilt one is refused', async () => {
    @Fqn('com.test.ui.SchemaAccount')
    @Dto()
    class Account {
      @Field('leyyo.core.PlainText')
      name!: string;
      @ServerSet()
      @Field('leyyo.core.PlainText')
      createdBy!: string;
      @Secret()
      @Field('leyyo.core.PlainText')
      pin!: string;
      @Field(Line)
      line!: Line;
    }
    class Unnamed {
      readonly id = 1;
    }
    Object.assign(globalThis, { leyyoSchemas: { Account, Unnamed } });
    const folder = vitestKit.tempFolder({
      'dist/account.js': 'export const { Account, Unnamed } = globalThis.leyyoSchemas;\n',
    });
    const out = folder.pathOf('schemas.json');
    const requestOf = (file: string): CliRequest & { result: string } => ({
      contract: 1,
      command: 'sync',
      kind: 'schema',
      words: [],
      options: {},
      result: out,
      project: {},
      definitions: ['Account', 'Unnamed'].map((name) => ({
        kind: 'dto',
        name,
        dir: folder.path,
        file,
      })),
    });
    await schemaDocument.run(requestOf('src/account.ts'));
    const schemas = JSON.parse(fs.readFileSync(out, 'utf8')) as Record<
      string,
      {
        kind: string;
        schema: { $ref: string; $defs: Record<string, { properties: Record<string, unknown> }> };
      }
    >;
    testMatch.same(Object.keys(schemas), ['com.test.ui.SchemaAccount']);
    assert.equal(schemas['com.test.ui.SchemaAccount']?.kind, 'dto');
    const { schema } = schemas['com.test.ui.SchemaAccount'];
    assert.equal(schema.$ref, '#/$defs/com.test.ui.SchemaAccount');
    testMatch.same(Object.keys(schema.$defs).sort(), [
      'com.test.ui.Line',
      'com.test.ui.SchemaAccount',
    ]);
    testMatch.like(schema.$defs['com.test.ui.SchemaAccount']?.properties, {
      createdBy: { readOnly: true },
      pin: { writeOnly: true, format: 'password' },
    });
    await assert.rejects(
      schemaDocument.run(requestOf('src/gone.ts')),
      testMatch.error({ code: 'leyyo.doc.cli.not-built' }),
    );
  });
});
