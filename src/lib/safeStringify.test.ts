// Copyright 2026 Andre Cipriani Bandarra
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { safeStringify } from './safeStringify';

function run(input: unknown) {
  const result = safeStringify(input);
  expect(() => JSON.parse(result.json)).not.toThrow();
  return result;
}

describe('safeStringify', () => {
  it('matches JSON.stringify for plain nested data', () => {
    const input = { a: [1, 'x', true, null, { b: { c: [] } }], n: 1.5, s: 'q"\n' };
    const { json, dropped } = run(input);
    expect(json).toBe(JSON.stringify(input));
    expect(dropped).toEqual([]);
  });

  it('follows native rules for undefined, functions and toJSON', () => {
    const input = { u: undefined, f: () => 1, d: new Date(0), arr: [undefined, () => 1] };
    const { json, dropped } = run(input);
    expect(json).toBe(JSON.stringify(input));
    expect(dropped).toEqual([]);
  });

  it('replaces a self reference with [Circular]', () => {
    const o: Record<string, unknown> = { x: 1 };
    o.self = o;
    const { json, dropped } = run(o);
    expect(JSON.parse(json)).toEqual({ x: 1, self: '[Circular]' });
    expect(dropped).toEqual([{ path: 'self', kind: 'Circular' }]);
  });

  it('reports bracket paths for cycles through arrays', () => {
    const root: { entries: Record<string, unknown>[] } = { entries: [{}] };
    root.entries[0].back = root.entries;
    const { dropped } = run(root);
    expect(dropped).toEqual([{ path: 'entries[0].back', kind: 'Circular' }]);
  });

  it('serializes shared non-circular references in full', () => {
    const shared = { v: 1 };
    const input = { a: shared, b: shared };
    const { json, dropped } = run(input);
    expect(json).toBe(JSON.stringify(input));
    expect(dropped).toEqual([]);
  });

  it('keeps an own "__proto__" key and null-prototype objects like JSON.stringify', () => {
    const input = JSON.parse('{"a":{"__proto__":{"p":1},"q":2}}') as unknown;
    const { json, dropped } = run(input);
    expect(json).toBe(JSON.stringify(input));
    expect(dropped).toEqual([]);
    const bare = Object.assign(Object.create(null), { k: 1 }) as unknown;
    expect(run(bare).json).toBe(JSON.stringify(bare));
  });

  it('lets errors from toJSON and getters propagate', () => {
    expect(() =>
      safeStringify({
        toJSON() {
          throw new Error('boom');
        },
      }),
    ).toThrow('boom');
    expect(() =>
      safeStringify({
        get g(): number {
          throw new Error('getter');
        },
      }),
    ).toThrow('getter');
  });

  it('uses the constructor name for a Window-like class', () => {
    class Window {}
    const { json, dropped } = run({ a: { w: new Window() } });
    expect(json).toBe('{"a":{"w":"[Window]"}}');
    expect(dropped).toEqual([{ path: 'a.w', kind: 'Window' }]);
  });

  // happy-dom's `window.constructor.name` is "Object" (real browsers report
  // "Window"), so this only proves the real window is replaced, not walked.
  it('replaces window with a placeholder', () => {
    const name = window.constructor.name;
    const { json, dropped } = run({ a: { w: window } });
    expect(json).toBe(`{"a":{"w":"[${name}]"}}`);
    expect(dropped).toEqual([{ path: 'a.w', kind: name }]);
  });

  it('replaces host objects with constructor-name placeholders', () => {
    const values = [document.createElement('div'), new Response('x'), new TypeError('x'), new Map()];
    for (const v of values) {
      const name = v.constructor.name;
      const { json, dropped } = run({ v });
      expect(JSON.parse(json)).toEqual({ v: `[${name}]` });
      expect(dropped).toEqual([{ path: 'v', kind: name }]);
    }
  });

  it('falls back to [Object] when the constructor name is missing', () => {
    const Anon = (() => class {})();
    Object.defineProperty(Anon, 'name', { value: '' });
    const noCtor = Object.create({});
    Object.defineProperty(noCtor, 'constructor', { value: undefined });
    const proto = Object.create(Object.prototype);
    const viaProto = Object.create(proto);
    Object.defineProperty(proto, 'constructor', { value: undefined });
    for (const v of [new Anon(), noCtor, viaProto]) {
      const { json } = run({ v });
      expect(JSON.parse(json)).toEqual({ v: '[Object]' });
    }
  });

  it('replaces bigint without throwing', () => {
    const { json, dropped } = run({ n: 10n });
    expect(JSON.parse(json)).toEqual({ n: '[BigInt]' });
    expect(dropped).toEqual([{ path: 'n', kind: 'BigInt' }]);
  });
});
