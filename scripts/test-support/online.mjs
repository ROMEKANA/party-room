import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {VERSION} from '../../web/version.js';
import {api} from '../../server/entry.js';

export function harness() {
  const sqlite = new DatabaseSync(':memory:');
  const directory = new URL('../../drizzle/',import.meta.url);
  for (const file of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL(file,directory),'utf8'));
  }
  const db = {
    async batch(queries) {
      sqlite.exec('BEGIN');
      try {
        const results = queries.map(query => query.execute());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      const query = args => {
        const execute = () => ({meta:statement.run(...args)});
        return {
          execute,
          async first() {return statement.get(...args) ?? null;},
          async all() {return {results:statement.all(...args)};},
          async run() {return execute();},
        };
      };
      return {...query([]),bind:(...args)=>query(args)};
    },
  };
  let now = 100;
  const req = async (route, payload, token, headers = {}) => {
    const request = new Request('https://tier.test/api/'+route,{
      method:payload?'POST':'GET',body:payload?JSON.stringify(payload):undefined,
      headers:{'X-App-Version':VERSION,...(token?{Authorization:'Bearer '+token}:{}),...headers},
    });
    const response = await api(request,db,now);
    return {...await response.json(),status:response.status};
  };
  async function join(name,avatarId = 'cat',previousToken) {
    const result = await req('join',{name,avatarId},previousToken);
    if (!result.token) return result;
    const {token} = result;
    const get = ()=>req('state',null,token);
    const history = id=>req(id ? 'history/'+id : 'history',null,token);
    const send = async (type,fields={},base) => {
      const s = (await get()).state;
      const r = base === undefined ? s?.round : base;
      return req('action',{id:crypto.randomUUID(),game:s?.game,scope:s?.scope,round:r?.id??null,version:r?.version??0,type,...(r?.draftRevision != null ? {draftRevision:r.draftRevision} : {}),...fields},token);
    };
    return {name,token,get,history,send,state:async()=>(await get()).state};
  }
  const raw = () => JSON.parse(sqlite.prepare('SELECT state FROM room').get().state);
  return {join,raw,req,sqlite,advance:ms=>{now+=ms;},db};
}

export const seats = s => s.players.filter(p=>!p.spectator).map(p=>p.id);
export const watchers = s => s.players.filter(p=>p.spectator).map(p=>p.id);

