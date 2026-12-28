import {lstat,readdir} from 'node:fs/promises';
import {posix} from 'node:path';
import {ASSET_TYPES} from '../server/core/asset-types.js';

export async function webAssets() {
  const assets = new Map();
  async function visit(directory, prefix, shared) {
    const entries = await readdir(directory,{withFileTypes:true});
    for (const entry of entries.sort((a,b)=>a.name < b.name ? -1 : Number(a.name > b.name))) {
      const file = directory+'/'+entry.name;
      const url = prefix+entry.name;
      if (!/^[\w.-]+$/.test(entry.name)) throw new Error('Unsupported asset path: '+file);
      if (entry.isDirectory()) {
        await visit(file,url+'/',shared);
        continue;
      }
      const extension = posix.extname(file).slice(1);
      if (!entry.isFile() || !Object.hasOwn(ASSET_TYPES,extension) || shared && extension !== 'js') {
        throw new Error('Unsupported public asset: '+file);
      }
      if (assets.has(url)) throw new Error('Duplicate asset URL: '+url);
      assets.set(url,{file,binary:extension === 'png'});
    }
  }
  const shared = await lstat('shared').catch(error=>{
    if (error.code !== 'ENOENT') throw error;
  });
  await visit('web','',false);
  if (shared) {
    if (!shared.isDirectory()) throw new Error('Expected a shared directory');
    await visit('shared','shared/',true);
  }
  for (const required of ['index.html','manifest.webmanifest']) {
    if (!assets.has(required)) throw new Error('Missing public asset: '+required);
  }
  return assets;
}
