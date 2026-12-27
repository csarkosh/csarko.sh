/**
 * long.mjs: a command of the owner's that says much more than a pipe holds and ends with 3, as a program
 * of its own, for the test of what arrives through the pipe.
 *
 *   node long.mjs test
 */

import { command } from '../../tools/lib.mjs';

await command(import.meta.url, {
  name: 'long',
  usage: 'usage: node long.mjs <test>',
  fits: () => true,
  async run({ print }) {
    for (let i = 0; i < 5000; i += 1) print(`line ${i} ${'x'.repeat(60)}`);
    return 3;
  },
});
