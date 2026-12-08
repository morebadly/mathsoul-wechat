export const PACK_SIZE = 3;

function sample(ids, count, random) {
  for (let index = 0; index < count; index++) {
    const next = index + Math.floor(random() * (ids.length - index));
    [ids[index], ids[next]] = [ids[next], ids[index]];
  }
  return ids.slice(0, count);
}

export function drawPack(people, seenIds, random = Math.random) {
  const seen = new Set(seenIds);
  const eligible = [...new Set(people.map(({ id }) => id))];
  if (eligible.length < PACK_SIZE) return null;
  const previous = eligible.filter(id => seen.has(id));
  const remaining = eligible.filter(id => !seen.has(id));
  if (remaining.length >= PACK_SIZE) {
    const hand = sample(remaining, PACK_SIZE, random);
    return { hand, seen: [...previous, ...hand] };
  }
  // Finish this round first. Only the top-up belongs to the new round.
  const topUp = sample(previous, PACK_SIZE - remaining.length, random);
  return { hand: [...remaining, ...topUp], seen: topUp };
}

// The 96-point torn foil edge is adapted from SimpleMkt PRISM (MIT, /pack/LICENSE.txt).
export function makeSeam() {
  const slope = (Math.random() - 0.5) * 2;
  let drift = 0;
  return Array.from({ length: 97 }, (_, index) => {
    const x = index / 96;
    drift = Math.max(-1.1, Math.min(1.1, drift + (Math.random() - 0.5) * 0.5));
    const y = 13 + slope * x + Math.sin(x * Math.PI * 2) + drift + (Math.random() - 0.5) * 1.2;
    return [x * 100, y];
  });
}
