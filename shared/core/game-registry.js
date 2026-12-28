export function gameRegistry(ids,definitions,legacyIds,required) {
  const registry = new Map();
  const reserved = new Set(legacyIds);
  if (reserved.size !== legacyIds.length || legacyIds.some(id=>!ids.includes(id))) {
    throw new Error('Invalid legacy game registration');
  }
  for (const definition of definitions) {
    const {id} = definition;
    if (!ids.includes(id) || reserved.has(id) || registry.has(id)) {
      throw new Error('Duplicate or unknown game registration: '+id);
    }
    for (const key of required) {
      if (typeof definition[key] !== 'function') throw new Error('Missing '+key+' for '+id);
    }
    if (!definition.history) throw new Error('Missing history registration for '+id);
    registry.set(id,definition);
  }
  for (const id of ids) {
    if (!reserved.has(id) && !registry.has(id)) throw new Error('Missing game registration: '+id);
  }
  return registry;
}
