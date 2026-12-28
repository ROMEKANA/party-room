export function historyRegistry(entries) {
  const handlers = new Map();
  for (const [id,handler] of entries) {
    if (handlers.has(id)) throw new Error('Duplicate history handler for '+id);
    handlers.set(id,handler);
  }
  return handlers;
}
