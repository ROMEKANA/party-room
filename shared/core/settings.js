export function settingChoices(field,context) {
  if (typeof field.choices === 'function') return field.choices(context);
  if (field.choices) return field.choices;
  if (field.type === 'boolean') return [true,false];
  if (field.min !== undefined && field.max !== undefined) {
    return Array.from({length:Math.floor((field.max-field.min)/(field.step ?? 1))+1},
      (_,index)=>field.min+index*(field.step ?? 1));
  }
  return [];
}

export function validSetting(field,value,context) {
  const choices = settingChoices(field,context);
  if (!choices.includes(value)) return false;
  if (value === null) return field.type === 'time' || field.type === 'player' || field.nullable === true;
  if (field.type === 'boolean') return typeof value === 'boolean';
  if (field.type === 'integer' || field.type === 'time') return Number.isInteger(value);
  if (field.type === 'player') return typeof value === 'string';
  return field.type === 'enum';
}

export function settingDefaults(fields) {
  return Object.fromEntries(fields.map(field=>[field.key,field.default]));
}

export function restoreDeclaredSettings(fields,stored,context = {}) {
  const values = settingDefaults(fields);
  const candidate = {...values,...stored};
  for (const field of fields) {
    const value = candidate[field.key];
    const check = {...context,values:candidate};
    if (validSetting(field,value,check) && (!field.validate || field.validate(value,check))) {
      values[field.key] = value;
    } else {
      candidate[field.key] = field.default;
    }
  }
  return values;
}

export function checkSettingsPatch(fields,current,patch,context = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return {invalidPatch:true};
  const values = {...current,...patch};
  const check = {...context,values};
  for (const [key,value] of Object.entries(patch)) {
    const field = fields.find(item=>item.key === key);
    if (!field || !validSetting(field,value,check)) return {invalidKey:key};
  }
  for (const field of fields) {
    if (field.validate && !field.validate(values[field.key],check)) return {invalidKey:field.key};
  }
  return {values};
}

export function formatSetting(field,value,context) {
  if (field.format) return field.format(value,context);
  if (value === null) return field.nullLabel ?? 'なし';
  if (field.type === 'boolean') return value ? 'ON' : 'OFF';
  if (field.labels && Object.hasOwn(field.labels,value)) return field.labels[value];
  return String(value)+(field.unit ?? '');
}
