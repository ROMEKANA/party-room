export function restoreSettings(saved,defaults,valid) {
  const result = {...defaults};
  for (const [key,value] of Object.entries(saved ?? {})) {
    if (valid(key,value)) result[key] = value;
  }
  return result;
}

export const settingChoice = (choices,key,value) =>
  Object.hasOwn(choices,key) && choices[key].includes(value);
