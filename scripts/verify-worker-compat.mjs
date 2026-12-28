import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import newWorker from '../dist/server/index.js';

const baseline = process.argv[2];
if (!baseline) throw new Error('Pass the path to the baseline dist/server/index.js');
const {default:oldWorker} = await import(pathToFileURL(resolve(baseline)));

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  for (const migration of ['0000_room.sql','0001_round_history.sql']) {
    sqlite.exec(readFileSync('drizzle/'+migration,'utf8'));
  }
  const db = {
    prepare(sql) {
      const stmt = sqlite.prepare(sql);
      const bound = (...args)=>{
        const execute = ()=>({meta:stmt.run(...args)});
        return {
          async first() {return stmt.get(...args) ?? null;},
          async all() {return {results:stmt.all(...args)};},
          async run() {return execute();},
          execute,
        };
      };
      return {...bound(),bind:bound};
    },
    async batch(operations) {
      sqlite.exec('BEGIN');
      try {
        const results = operations.map(query=>query.execute());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return {sqlite,db};
}

const reference = fixture();
const mixed = fixture();
let clock = 100_000, step = 0;
const actualNow = Date.now;
Date.now = ()=>clock;
try {
  const versionResponse = await oldWorker.fetch(new Request('https://test.local/api/version'),{DB:reference.db});
  assert.equal(versionResponse.status,200);
  const {version:baselineVersion} = await versionResponse.json();
  const request = async (fixture,worker,path,token,body,version=baselineVersion)=>{
    const res=await worker.fetch(new Request('https://test.local/api/'+path,{
      method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
      headers:{'X-App-Version':version,...(token ? {Authorization:'Bearer '+token} : {})},
    }),{DB:fixture.db});
    return {status:res.status,body:await res.json()};
  };
  const join = name=>request(reference,oldWorker,'join',null,{name});
  const host=(await join('Host')).body.token, guest=(await join('Guest')).body.token;
  const observer=(await join('Observer')).body.token;
  const state = async(token=host)=>(await request(reference,oldWorker,'state',token)).body.state;
  const payload = (s,type,fields={})=>({id:crypto.randomUUID(),type,game:s.game,scope:s.scope,
    round:s.round?.id??null,version:s.round?.version??0,...fields});
  const setup = async (type,fields)=>{
    const result=await request(reference,oldWorker,'action',host,payload(await state(),type,fields));
    assert.equal(result.status,200,type);
  };
  await setup('participation',{player:'Observer',spectating:true});
  await setup('browse',{choice:'number-clash'});
  await setup('choose',{choice:'number-clash'});
  await setup('settings',{settings:{seconds:null,revealMs:750,judgmentMs:750}});
  await setup('start');
  const original = reference.sqlite.prepare('SELECT * FROM room').get();
  mixed.sqlite.prepare('INSERT INTO room VALUES (?,?,?)').run(original.id,original.revision,original.state);
  const room = ()=>reference.sqlite.prepare('SELECT state FROM room').get().state;
  const compare = async (path,token,body,version)=>{
    const legacy=await request(reference,oldWorker,path,token,body,version);
    const candidate=await request(mixed,step++%2 === 0 ? newWorker : oldWorker,path,token,body,version);
    const protocol = response=>{
      const {version,...body} = response.body;
      return {status:response.status,body};
    };
    assert.deepEqual(protocol(candidate),protocol(legacy));
    assert.deepEqual(JSON.parse(mixed.sqlite.prepare('SELECT state FROM room').get().state),JSON.parse(room()));
    return candidate;
  };
  const first=await compare('state',observer,undefined,'11.0.1');
  assert.equal(first.body.state.round.unused,undefined);
  for (let turn=1;turn<=9;turn++) {
    const before=JSON.parse(room()).round;
    clock=before.startsAt;
    const current=(await compare('state',host)).body.state;
    const action=payload(current,'numberCard',{turn,card:turn,sequence:1});
    const own=await compare('action',host,action,'11.0.1');
    assert.equal(own.status,200);
    assert.equal((await compare('action',host,action,'11.0.1')).status,200);
    const rejected=await compare('action',observer,payload(current,'numberCard',{turn,card:turn,sequence:1}));
    assert.equal(rejected.status,403);
    const submitted=await compare('action',guest,payload(current,'numberCard',{turn,card:turn,sequence:1}));
    assert.equal(submitted.status,200);
    clock=JSON.parse(room()).round.closesAt;
    assert.equal((await compare('state',observer)).body.state.round.phase,'reveal');
    clock=JSON.parse(room()).round.phaseUntil;
    assert.equal((await compare('state',host)).body.state.round.phase,'judgment');
    clock=JSON.parse(room()).round.phaseUntil;
    await compare('state',host);
  }
  const final=await compare('state',guest,undefined,'11.0.1');
  assert.equal(final.body.state.round.phase,'result');
  const history=await compare('history?game=number-clash',host);
  assert.equal(history.body.record.length,1);
  const detail=await compare('history/'+history.body.record[0].id,host);
  assert.equal(detail.body.record.ranking.length,2);
  assert.deepEqual(mixed.sqlite.prepare('SELECT * FROM round_history').all(),
    reference.sqlite.prepare('SELECT * FROM round_history').all());
  console.log(step+' request/state comparisons, history bytes equal, old → new → old');
} finally {
  Date.now=actualNow;
}
