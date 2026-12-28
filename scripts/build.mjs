import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {webAssets} from './web-assets.mjs';
import {NAMED_IMPORT,resolveModule,workerModules} from './worker-modules.mjs';

const apiEntry = 'server/entry.js';
const assetsEntry = 'server/assets.js';
const modules = await workerModules([apiEntry,assetsEntry]);
const assets = await webAssets();
const files = new Set([...assets.values()].map(({file})=>file));
const assetEntries = [];
for (const [url,{file,binary}] of assets) {
  const content = await readFile(file);
  if (file.endsWith('.js')) {
    for (const [, , ,reference] of content.toString('utf8').matchAll(NAMED_IMPORT)) {
      const dependency = resolveModule(file,reference);
      if (!files.has(dependency)) throw new Error('Non-public import in '+file+': '+reference);
    }
  }
  const value = binary
    ? 'Uint8Array.from(atob('+JSON.stringify(content.toString('base64'))+'), byte => byte.charCodeAt(0))'
    : JSON.stringify(content.toString('utf8'));
  assetEntries.push('  '+JSON.stringify(url)+': '+value);
}
await mkdir('dist/server',{recursive:true});
await mkdir('dist/.openai',{recursive:true});
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
const output = [
  'const modules = {}, cache = {};',
  ...modules,
  'const assets = {',
  assetEntries.join(',\n'),
  '};',
  'const {api} = modules['+JSON.stringify(apiEntry)+']();',
  'const {staticResponse} = modules['+JSON.stringify(assetsEntry)+']();',
  "export default {fetch(request, env) {",
  "  return new URL(request.url).pathname.startsWith('/api/')",
  "    ? api(request,env.DB)",
  "    : staticResponse(request,assets);",
  "}};",
];
await writeFile('dist/server/index.js',output.join('\n')+'\n');
await import('../dist/server/index.js');
