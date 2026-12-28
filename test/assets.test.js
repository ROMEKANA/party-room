import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,cp,rm,readFile,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import worker from '../dist/server/index.js';
import {staticResponse} from '../server/assets.js';
import {webAssets} from '../scripts/web-assets.mjs';
import {VERSION} from '../web/version.js';

test('development and Worker serve identical public files, headers, and private-file rejection',async()=>{
  const files = await webAssets();
  const dev = Object.fromEntries(await Promise.all([...files].map(async ([url,{file}])=>[url,await readFile(file)])));
  const paths = ['',...files.keys(),'server/hint-topics.js','docs/ARCHITECTURE.md','shared/missing.js'];
  for (const path of paths) {
    const request = new Request('http://local.test/'+path);
    const one = staticResponse(request,dev);
    const two = await worker.fetch(request,{});
    assert.equal(one.status,two.status,path);
    assert.equal(one.headers.get('content-type'),two.headers.get('content-type'),path);
    assert.equal(one.headers.get('content-security-policy'),two.headers.get('content-security-policy'),path);
    assert.deepEqual(await one.arrayBuffer(),await two.arrayBuffer(),path);
  }
  assert.deepEqual(await (await worker.fetch(new Request('http://local.test/api/version'),{})).json(),{version:VERSION});
});

test('build resolves nested imports and rejects unsafe, unresolved, duplicate, and cyclic entries',async t=>{
  const root = await mkdtemp(join(tmpdir(),'party-assets-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const write = async (name,text)=>{
    await mkdir(join(root,name,'..'),{recursive:true});
    await writeFile(join(root,name),text);
  };
  await cp('scripts',join(root,'scripts'),{recursive:true});
  await cp('server/assets.js',join(root,'server/assets.js'));
  await cp('server/core/asset-types.js',join(root,'server/core/asset-types.js'));
  await write('package.json','{"type":"module"}');
  await write('.openai/hosting.json','{}');
  await write('web/index.html','<link rel="stylesheet" href="./nest/style.css">');
  await write('web/manifest.webmanifest','{}');
  await write('web/nest/style.css','.a{background:url(./asset.png)}');
  const binary = Buffer.from([137,80,78,71,0,255]);
  await write('web/nest/asset.png',binary);
  await write('web/nest/screen.js',"import {value} from '../../shared/data.js';\nexport const shown = value;\n");
  await write('shared/data.js','export const value = 42;\n');
  const entry = "import {answer} from './nested/module.js';\nexport const api = () => Response.json({answer});\n";
  await write('server/entry.js',entry);
  await write('server/nested/module.js',"import {value} from '../../shared/data.js';\nexport const answer = value;\n");
  const build = ()=>spawnSync(process.execPath,['scripts/build.mjs'],{cwd:root,encoding:'utf8'});
  assert.equal(build().status,0);
  const {default:bundle} = await import(join(root,'dist/server/index.js'));
  assert.deepEqual(await (await bundle.fetch(new Request('http://local.test/api/test'),{})).json(),{answer:42});
  assert.deepEqual(Buffer.from(await (await bundle.fetch(new Request('http://local.test/nest/asset.png'),{})).arrayBuffer()),binary);
  assert.equal((await bundle.fetch(new Request('http://local.test/shared/data.js'),{})).status,200);
  assert.equal((await bundle.fetch(new Request('http://local.test/server/nested/module.js'),{})).status,404);
  await write('server/nested/module.js',"import {api} from '../entry.js';\nexport const answer = api;\n");
  assert.match(build().stderr,/Circular module dependency/);
  await write('server/nested/module.js',"import {value} from '../../shared/missing.js';\nexport const answer = value;\n");
  assert.match(build().stderr,/Unresolved module/);
  await write('server/nested/module.js',"import {value} from '../../../shared/data.js';\nexport const answer = value;\n");
  assert.match(build().stderr,/Import leaves source directories/);
  await write('server/nested/module.js','export const answer = 42;\n');
  await write('web/shared/data.js','export const value = 0;\n');
  assert.match(build().stderr,/Duplicate asset URL/);
  await rm(join(root,'web/shared'),{recursive:true});
  await symlink(join(root,'server/entry.js'),join(root,'web/mirror.js'));
  assert.match(build().stderr,/Unsupported public asset/);
  await rm(join(root,'web/mirror.js'));
  await write('web/nest/private.txt','synthetic');
  assert.match(build().stderr,/Unsupported public asset/);
});
