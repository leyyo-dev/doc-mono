import { DeveloperError, logger } from '@leyyo/core';
import {
  CardSlotItems,
  FormLayoutItems,
  UiAccessItems,
  UiModeItems,
  type FormGroup,
  type UiAccess,
  type UiGroup,
  type UiMode,
  type UiOverlay,
  type UiOverlayProperty,
  type UiProperty,
  type UiText,
} from '@leyyo/doc-types';
import { FQN } from './leyyo/namespace.ts';
import { widgetTypes } from './widget-types.ts';

/** The keys an overlay may have, at the top, of a group and of a field. */
const TOP_KEYS: readonly string[] = [
  'formatVersion',
  'name',
  'layout',
  'order',
  'groups',
  'properties',
];
const GROUP_KEYS: readonly string[] = ['title', 'order', 'parent', 'layout'];
const PROPERTY_KEYS: readonly string[] = [
  'widget',
  'group',
  'title',
  'hint',
  'info',
  'placeholder',
  'list',
  'card',
  'modes',
];
const TEXT_KEYS = ['hint', 'info', 'placeholder'] as const;

/** How far an access keeps a field from being edited: an overlay may only raise it. */
const ACCESS_RANK: Readonly<Record<UiAccess, number>> = { editable: 0, 'read-only': 1, hidden: 2 };

const log = logger.named(FQN.of('UiOverlay'));

/**
 * Puts the overlay of a designer on the descriptor of a DTO (`uiOf`), checking that it changes
 * only how the DTO is shown.
 */
export interface UiOverlayTool {
  /**
   * Checks the overlay of the DTO `name` against its fields and gives the fields with it on top,
   * in its order. A field it names that the DTO does not have is left out with a warning.
   * @throws {DeveloperError} `leyyo.doc.ui-overlay`: another DTO or version, a key that would
   * change what the DTO is, a widget the field does not allow, a wider mode or a wrong value.
   */
  properties(
    name: string,
    properties: Readonly<Record<string, UiProperty>>,
    overlay: UiOverlay,
  ): Readonly<Record<string, UiProperty>>;
  /** The groups of the DTO (`@Widget({ form: { groups } })`) with the parents and layouts of the overlay. */
  given(
    given: Readonly<Record<string, FormGroup>>,
    overlay: UiOverlay,
  ): Readonly<Record<string, FormGroup>>;
  /**
   * The resolved groups with the titles and places of the overlay; checks that each parent is a
   * group and that no group is inside itself.
   * @throws {DeveloperError} `leyyo.doc.ui-overlay`.
   */
  groups(
    name: string,
    groups: Readonly<Record<string, UiGroup>>,
    overlay: UiOverlay,
  ): Readonly<Record<string, UiGroup>>;
}

class UiOverlayToolImpl implements UiOverlayTool {
  properties(
    name: string,
    properties: Readonly<Record<string, UiProperty>>,
    overlay: UiOverlay,
  ): Readonly<Record<string, UiProperty>> {
    this._top(name, overlay);
    const changed: Record<string, UiProperty> = {};
    for (const [field, property] of Object.entries(properties)) {
      const given = overlay.properties?.[field];
      changed[field] =
        given === undefined ? property : this._property(name, field, property, given);
    }
    const stale = [...Object.keys(overlay.properties ?? {}), ...(overlay.order ?? [])].filter(
      (f) => !(f in properties),
    );
    if (stale.length > 0) {
      log.warn('the overlay names fields the DTO does not have; left out', {
        dto: name,
        fields: [...new Set(stale)],
        fix: 'Remove them from the overlay (src/assets/leyyo/ui-overlay), or open the DTO in the designer again.',
      });
    }
    const first = (overlay.order ?? []).filter((f) => f in changed);
    const rest = Object.keys(changed).filter((f) => !first.includes(f));
    const ordered: Record<string, UiProperty> = {};
    for (const f of [...first, ...rest]) {
      const property = changed[f];
      if (property !== undefined) {
        ordered[f] = property;
      }
    }
    return ordered;
  }

  given(
    given: Readonly<Record<string, FormGroup>>,
    overlay: UiOverlay,
  ): Readonly<Record<string, FormGroup>> {
    const merged: Record<string, FormGroup> = { ...given };
    for (const [group, o] of Object.entries(overlay.groups ?? {})) {
      const base = given[group] ?? {};
      const parent = o.parent === null ? undefined : (o.parent ?? base.parent);
      const layout = o.layout ?? base.layout;
      merged[group] = {
        ...(parent === undefined ? {} : { parent }),
        ...(layout === undefined ? {} : { layout }),
      };
    }
    return merged;
  }

  groups(
    name: string,
    groups: Readonly<Record<string, UiGroup>>,
    overlay: UiOverlay,
  ): Readonly<Record<string, UiGroup>> {
    for (const [group, value] of Object.entries(groups)) {
      if (value.parent !== undefined && !(value.parent in groups)) {
        throw this._error(name, `the group ${group} is inside ${value.parent}, which is no group`, {
          group,
        });
      }
      const seen = new Set([group]);
      for (let parent = value.parent; parent !== undefined; parent = groups[parent]?.parent) {
        if (seen.has(parent)) {
          throw this._error(name, `the group ${group} is inside itself`, {
            path: [...seen, parent],
          });
        }
        seen.add(parent);
      }
    }
    // The groups of each parent in their order, the ones the overlay places moved to their place.
    const result: Record<string, UiGroup> = {};
    const parents = new Set(Object.values(groups).map((g) => g.parent));
    for (const parent of parents) {
      const own = Object.entries(groups)
        .filter(([, g]) => g.parent === parent)
        .sort(([, a], [, b]) => a.order - b.order)
        .map(([g]) => g);
      const placed = own
        .filter((g) => overlay.groups?.[g]?.order !== undefined)
        .sort((a, b) => (overlay.groups?.[a]?.order ?? 0) - (overlay.groups?.[b]?.order ?? 0));
      const ordered = own.filter((g) => !placed.includes(g));
      for (const g of placed) {
        ordered.splice(Math.min(overlay.groups?.[g]?.order ?? 0, ordered.length), 0, g);
      }
      ordered.forEach((g, order) => {
        const base = groups[g];
        const title = overlay.groups?.[g]?.title;
        if (base !== undefined) {
          result[g] = { ...base, ...(title === undefined ? {} : { title }), order };
        }
      });
    }
    // In the order of the groups as given.
    const sorted: Record<string, UiGroup> = {};
    for (const g of Object.keys(groups)) {
      const group = result[g];
      if (group !== undefined) {
        sorted[g] = group;
      }
    }
    return sorted;
  }

  /** Checks the top of the overlay and the keys of its groups. */
  private _top(name: string, overlay: UiOverlay): void {
    this._keys(name, overlay, TOP_KEYS, 'the overlay');
    const version: unknown = overlay.formatVersion;
    if (version !== 1) {
      throw this._error(name, `the version ${String(version)} is not known`, {
        formatVersion: version,
      });
    }
    if (overlay.name !== name) {
      throw this._error(name, `it is the overlay of ${overlay.name}`, {
        overlay: overlay.name,
      });
    }
    this._oneOf(name, 'layout', overlay.layout, FormLayoutItems);
    for (const [group, value] of Object.entries(overlay.groups ?? {})) {
      this._keys(name, value, GROUP_KEYS, `the group ${group}`);
      this._oneOf(name, `groups.${group}.layout`, value.layout, FormLayoutItems);
      if (value.title !== undefined) {
        this._text(name, `groups.${group}.title`, value.title);
      }
      const order: unknown = value.order;
      if (
        order !== undefined &&
        (typeof order !== 'number' || !Number.isInteger(order) || order < 0)
      ) {
        throw this._error(name, `the order of the group ${group} is a whole number from 0`, {
          group,
        });
      }
    }
  }

  /** A field with the overlay on top. */
  private _property(
    name: string,
    field: string,
    property: UiProperty,
    given: UiOverlayProperty,
  ): UiProperty {
    this._keys(name, given, PROPERTY_KEYS, `the field ${field}`);
    const result: Record<string, unknown> = { ...property };
    if (given.widget !== undefined) {
      if (!(property.widgets as readonly string[]).includes(given.widget)) {
        throw this._error(name, `${field} cannot be shown with ${given.widget}`, {
          field,
          widgets: property.widgets,
          hint: 'A field is shown only with the widgets its type allows; the DTO fixes one with @Widget({ type }).',
        });
      }
      result['widget'] = given.widget;
      delete result['fallbackWidget'];
      if (!widgetTypes.isOwn(given.widget)) {
        // Where the added widget is not known, the field is shown as without the overlay.
        result['fallbackWidget'] = widgetTypes.isOwn(property.widget)
          ? property.widget
          : property.fallbackWidget;
      }
    }
    if (given.group !== undefined) {
      this._set(result, 'group', given.group);
    }
    if (given.title !== undefined) {
      this._text(name, `${field}.title`, given.title);
      result['title'] = given.title;
    }
    for (const key of TEXT_KEYS) {
      const text = given[key];
      if (text !== undefined) {
        if (text !== null) {
          this._text(name, `${field}.${key}`, text);
        }
        this._set(result, key, text);
      }
    }
    if (given.list !== undefined) {
      this._keys(name, given.list, ['isDefault'], `the list of ${field}`);
      const next = {
        ...(given.list.isDefault === true ? { isDefault: true } : {}),
        ...(property.list?.isSortable === true ? { isSortable: true } : {}),
      };
      this._set(result, 'list', Object.keys(next).length === 0 ? null : next);
    }
    if (given.card !== undefined) {
      this._oneOf(name, `${field}.card`, given.card ?? undefined, CardSlotItems);
      this._set(result, 'card', given.card);
    }
    if (given.modes !== undefined) {
      result['modes'] = this._modes(name, field, property.modes, given.modes);
    }
    return result as unknown as UiProperty;
  }

  /** The modes of a field with the overlay's, each only narrower. */
  private _modes(
    name: string,
    field: string,
    modes: Readonly<Record<UiMode, UiAccess>>,
    given: Readonly<Partial<Record<UiMode, UiAccess>>>,
  ): Readonly<Record<UiMode, UiAccess>> {
    const result = { ...modes };
    for (const [mode, access] of Object.entries(given)) {
      if (!(UiModeItems as readonly string[]).includes(mode)) {
        throw this._error(name, `${mode} of ${field} is not a mode`, { field, mode });
      }
      this._oneOf(name, `${field}.modes.${mode}`, access, UiAccessItems);
      const base = modes[mode as UiMode];
      if (ACCESS_RANK[access] < ACCESS_RANK[base]) {
        throw this._error(
          name,
          `${field} is ${base} in ${mode}; an overlay cannot make it ${access}`,
          {
            field,
            mode,
            hint: 'An overlay may hide a field or show it only, never let it be edited where the DTO does not.',
          },
        );
      }
      result[mode as UiMode] = access;
    }
    return result;
  }

  /** Sets a key, or removes it for `null`. */
  private _set(result: Record<string, unknown>, key: string, value: unknown): void {
    if (value === null) {
      Reflect.deleteProperty(result, key);
    } else {
      result[key] = value;
    }
  }

  /** Refuses the keys that are not of a part of an overlay. */
  private _keys(name: string, value: object, keys: readonly string[], where: string): void {
    const other = Object.keys(value).filter((k) => !keys.includes(k));
    if (other.length > 0) {
      throw this._error(name, `${where} changes ${other.join(', ')}`, {
        keys: other,
        hint: `An overlay changes only how a DTO is shown: ${keys.join(', ')} of ${where}; the fields, types, checks, required, readOnly, relations and filters are the DTO's.`,
      });
    }
  }

  private _oneOf(name: string, key: string, value: unknown, items: readonly string[]): void {
    if (value !== undefined && !items.includes(value as string)) {
      throw this._error(name, `${key} is one of ${items.join(', ')}`, { key });
    }
  }

  private _text(name: string, key: string, value: UiText): void {
    const text: unknown = value;
    if (
      typeof text !== 'object' ||
      text === null ||
      typeof (text as UiText).root !== 'string' ||
      typeof (text as UiText).key !== 'string'
    ) {
      throw this._error(name, `${key} is a text key: { root, key }`, { key });
    }
  }

  private _error(name: string, message: string, params: Record<string, unknown>): DeveloperError {
    return new DeveloperError('leyyo.doc.ui-overlay', `The overlay of ${name}: ${message}`, {
      dto: name,
      fix: `Correct src/assets/leyyo/ui-overlay/${name}.json, or open the DTO in the designer again.`,
      ...params,
    });
  }
}

/** Puts overlays on UI descriptors. */
export const uiOverlayTool: UiOverlayTool = new UiOverlayToolImpl();
