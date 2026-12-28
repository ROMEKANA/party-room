import {lstat,readFile} from 'node:fs/promises';
import {posix} from 'node:path';

export const NAMED_IMPORT = /^import\s+\{([^}]+)\}\s+from\s+(['"])([^'"]+)\2;[ \t]*$/gm;
const EXPORT = /^export ((?:async )?(?:function|class|const) (\w+))/gm;

export function resolveModule(name, reference) {
  if (!reference.startsWith('./') && !reference.startsWith('../')) {
    throw new Error('Expected a relative import in '+name+': '+reference);
  }
  const resolved = posix.normalize(posix.join(posix.dirname(name),reference));
  if (!/^(server|web|shared)\/(?:[\w.-]+\/)*[\w.-]+\.js$/.test(resolved)) {
    throw new Error('Import leaves source directories in '+name+': '+reference);
  }
  return resolved;
}

export async function workerModules(entries) {
  const modules = new Map();
  const active = new Set();
  async function visit(name) {
    if (active.has(name)) throw new Error('Circular module dependency: '+[...active,name].join(' → '));
    if (modules.has(name)) return;
    active.add(name);
    const segments = name.split('/');
    for (let i=1; i<=segments.length; i++) {
      const path = segments.slice(0,i).join('/');
      const info = await lstat(path).catch(error=>{
        if (error.code === 'ENOENT') throw new Error('Unresolved module: '+name);
        throw error;
      });
      if (i===segments.length ? !info.isFile() : !info.isDirectory()) {
        throw new Error('Unsupported module path: '+path);
      }
    }
    const source = await readFile(name,'utf8');
    const imports = [...source.matchAll(NAMED_IMPORT)];
    const exports = [...source.matchAll(EXPORT)].map(([, , binding])=>binding);
    const body = source.replace(NAMED_IMPORT,(_,names,quote,reference)=>{
      const keys = names.replace(/\s+as\s+/g,':');
      return 'const {'+keys+'} = modules['+JSON.stringify(resolveModule(name,reference))+']();';
    }).replace(EXPORT,'$1');
    if (/^\s*(?:import|export)\s/m.test(body) || /\bimport\s*\(/.test(body)) {
      throw new Error('Unsupported module statement in '+name);
    }
    for (const [,names,,reference] of imports) {
      const dependency = resolveModule(name,reference);
      await visit(dependency);
      for (const binding of names.split(',').map(text=>text.trim()).filter(Boolean)) {
        const [original] = binding.split(/\s+as\s+/);
        if (!modules.get(dependency).exports.includes(original)) {
          throw new Error('Missing export '+original+' from '+dependency+' in '+name);
        }
      }
    }
    active.delete(name);
    modules.set(name,{exports,body});
  }
  for (const entry of entries) await visit(entry);
  return [...modules].map(([name,{exports,body}])=>{
    const key = JSON.stringify(name);
    return 'modules['+key+'] = () => cache['+key+'] ??= (() => {\n'+body+
      '\nreturn {'+exports.join(',')+'};\n})();';
  });
}
