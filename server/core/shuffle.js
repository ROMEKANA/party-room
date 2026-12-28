export function shuffle(values, ...fixedIndices) {
  // Draw callers can still supply a deterministic random function as the second argument.
  const random = typeof fixedIndices[0] === 'function' ? fixedIndices.shift() : Math.random;
  const fixed = new Set(fixedIndices);
  const copy = [...values];
  const positions = Array.from(copy.keys()).filter(index => !fixed.has(index));
  for (let i = positions.length - 1; i > 0; i--) {
    const a = positions[i], b = positions[Math.floor(random() * (i + 1))];
    [copy[a], copy[b]] = [copy[b], copy[a]];
  }
  return copy;
}
