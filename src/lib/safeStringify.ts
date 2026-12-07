// Copyright 2026 Andre Cipriani Bandarra
// SPDX-License-Identifier: Apache-2.0

/**
 * `JSON.stringify` that never fails on cycles or host objects (see #167).
 *
 * Output is byte-identical to `JSON.stringify` for plain JSON data. Ancestor
 * cycles become `"[Circular]"`, non-plain objects (Window, DOM nodes, Response,
 * Error, Map, ...) become `"[<ConstructorName>]"`, and bigint becomes
 * `"[BigInt]"`. Each replacement is reported in `dropped`.
 */

export interface DroppedValue {
  /** Dot/bracket path from the root, same format as `findCycle`. */
  path: string;
  /** `Circular`, `BigInt`, or the constructor name of the replaced object. */
  kind: string;
}

export function safeStringify(value: unknown): { json: string; dropped: DroppedValue[] } {
  const dropped: DroppedValue[] = [];
  const stack = new WeakSet<object>();

  const drop = (path: string, kind: string, placeholder: string): string => {
    dropped.push({ path, kind });
    return placeholder;
  };

  const sanitize = (input: unknown, key: string, path: string): unknown => {
    let v = input;
    if (typeof v === 'bigint') return drop(path, 'BigInt', '[BigInt]');
    if (typeof v === 'object' && v !== null) {
      const toJSON = (v as { toJSON?: unknown }).toJSON;
      if (typeof toJSON === 'function') v = toJSON.call(v, key);
    }
    if (typeof v === 'bigint') return drop(path, 'BigInt', '[BigInt]');
    if (typeof v !== 'object' || v === null) return v;

    if (stack.has(v)) return drop(path, 'Circular', '[Circular]');

    if (!Array.isArray(v)) {
      const proto: unknown = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) {
        const ctor = (v as { constructor?: unknown }).constructor;
        const name = typeof ctor === 'function' && ctor.name ? ctor.name : 'Object';
        return drop(path, name, `[${name}]`);
      }
    }

    stack.add(v);
    try {
      if (Array.isArray(v)) {
        return v.map((item, i) => sanitize(item, String(i), `${path}[${i}]`));
      }
      // Null prototype: plain assignment of an own "__proto__" key must create a
      // property (like JSON.parse does), not invoke the prototype setter.
      const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
      for (const k of Object.keys(v)) {
        out[k] = sanitize((v as Record<string, unknown>)[k], k, path ? `${path}.${k}` : k);
      }
      return out;
    } finally {
      stack.delete(v);
    }
  };

  const clean = sanitize(value, '', '');
  return { json: JSON.stringify(clean), dropped };
}
