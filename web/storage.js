export function readStorage(storage,key) {
  try { return globalThis[storage].getItem(key); } catch { return null; }
}

export function writeStorage(storage,key,value) {
  try {
    if (value === null) globalThis[storage].removeItem(key);
    else globalThis[storage].setItem(key,value);
  } catch {}
}
