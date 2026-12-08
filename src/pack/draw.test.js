import test from 'node:test';
import assert from 'node:assert/strict';
import { drawPack } from './draw.js';

test('each pack contains three different teammates, including at a round boundary', () => {
  const pool = Array.from({length:7}, (_, id) => ({id}));
  const first = drawPack(pool, [], () => .7);
  const second = drawPack(pool, first.seen, () => .2);
  const third = drawPack(pool, second.seen, () => .5);
  for (const pack of [first, second, third]) {
    assert.equal(pack.hand.length, 3);
    assert.equal(new Set(pack.hand).size, 3);
  }
  assert.equal(new Set([...first.hand, ...second.hand]).size, 6);
  assert.ok(!second.seen.includes(third.hand[0]));
  assert.deepEqual(third.seen, third.hand.slice(1));
});

test('only opens with at least three different eligible people', () => {
  assert.equal(drawPack([], []), null);
  assert.equal(drawPack([{id:1},{id:2},{id:2}], []), null);
  const ids = [1,2,3];
  const pack = drawPack(ids.map(id => ({id})), [1,2,3,99]);
  assert.deepEqual(new Set(pack.hand), new Set(ids));
});
