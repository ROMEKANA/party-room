export const VERSION = '10.0.0';
export const validVersion = value => typeof value === 'string' && /^\d+\.\d+\.\d+$/.test(value);

export function newerVersion(candidate, current = VERSION) {
  if (!validVersion(candidate) || !validVersion(current)) return false;
  const installed = current.split('.').map(Number);
  for (const [index, part] of candidate.split('.').map(Number).entries()) {
    if (part !== installed[index]) return part > installed[index];
  }
  return false;
}
