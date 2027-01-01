// A 2D context that writes down what it is asked to do, and refuses a number that is not one.
import assert from 'node:assert/strict';

export function recording(log = []) {
  const check = (name, values) => {
    for (const value of values) {
      assert.ok(value !== undefined && !Number.isNaN(value) && !/NaN|undefined/.test(String(value)), `${name}(${values})`);
    }
  };
  const call = (name, ...values) => {
    check(name, values);
    log.push([name, ...values]);
  };
  const target = {
    // The banner asks for the letters of the heading that it hangs behind.
    canvas: { closest: (of) => (of === '.scene' ? { parentElement: { querySelector: () => ({}) } } : null) },
    measureText: (text) => ({ width: text.length * 52 }),
    createLinearGradient(...values) {
      call('createLinearGradient', ...values);
      return { addColorStop: (...stop) => call('addColorStop', ...stop) };
    },
  };
  const ctx = new Proxy(target, {
    get: (own, name) => own[name] ?? ((...values) => call(name, ...values)),
    set(_, name, value) {
      check(name, [value]);
      log.push([name, typeof value === 'object' ? 'gradient' : value]);
      // Kept, since the lanterns read their alpha back.
      target[name] = value;
      return true;
    },
  });
  return { ctx, log };
}
