import test from 'node:test';
import assert from 'node:assert/strict';
import {serverGames} from '../../server/entry.js';
import {action} from '../../server/game.js';
import {snapshot} from '../../server/history.js';
import {initialRoom,join,prepareRoom,playing} from '../../server/room.js';
import {visible} from '../../server/visibility.js';
import {gameRegistry} from '../../shared/core/game-registry.js';
import {checkSettingsPatch,restoreDeclaredSettings} from '../../shared/core/settings.js';
import {clientGames} from '../../web/core/game-registration.js';
import {registeredScreen} from '../../web/core/registered-screen.js';
import {GAME_IDS} from '../../web/games.js';

test('catalog and both registration layers agree without including the fixture',()=>{
  assert.equal(GAME_IDS.includes('fixture-counter'),false);
  assert.deepEqual([...serverGames.keys()],[...clientGames.keys()]);
  assert.deepEqual([...serverGames.keys()].sort(),[...GAME_IDS].sort());
  for (const game of serverGames.values()) {
    assert.equal(typeof game.history.snapshot,'function');
    assert.equal(typeof game.history.canRead,'function');
    assert.equal(typeof clientGames.get(game.id).history.detail,'function');
  }
});

test('a separately registered game uses settings, dispatch, projection, history and UI without adding a common branch',()=>{
  const id = 'fixture-counter';
  const fields = [{key:'target',label:'目標',type:'integer',choices:[1,2],default:2,group:'basic'}];
  const read = state=>restoreDeclaredSettings(fields,state.counterSettings);
  const server = {
    id,meta:{title:'試験',min:2,max:2},
    settings:{storageKey:'counterSettings',read,apply:(state,patch)=>checkSettingsPatch(fields,read(state),patch).values},
    start:(state,ids)=>({ids,id:'round-fixture',version:0,phase:'running',total:0,target:read(state).target,secret:9}),
    isFinished:round=>round.phase === 'end',
    operations:{increment:{handle(round) {
      round.total++;
      round.version++;
      if (round.total >= round.target) round.phase = 'end';
    }}},
    project:state=>({fields:{counterSettings:read(state)},round:state.round
      ? {id:state.round.id,version:state.round.version,total:state.round.total,phase:state.round.phase}
      : null}),
    history:{snapshot:round=>({details:{total:round.total}}),canRead:record=>Number.isInteger(record.total)},
  };
  const rendered = [];
  const client = {
    id,screen:{playClass:'fixture-screen',resultClass:'fixture-result'},
    create:()=>({render:(root,state)=>rendered.push([root.className,state.round.total])}),
    history:{detail:()=>{}},
  };
  const servers = gameRegistry([id],[server],[],['start','isFinished','project']);
  const clients = gameRegistry([id],[client],[],['create']);
  const room = initialRoom();
  room.counterSettings = {target:'invalid',obsolete:true};
  prepareRoom(room,servers);
  assert.deepEqual(room.counterSettings,{target:2});
  const host = join(room,'Host',100);
  join(room,'Guest',100);
  const send = (type,fields={})=>action(room,host,{
    type,game:room.game,scope:room.scope,hostEpoch:room.hostEpoch,round:room.round?.id ?? null,
    version:room.round?.version ?? 0,...fields,
  },100,servers);
  send('browse',{choice:id});
  send('choose',{choice:id});
  send('settings',{settings:{target:1}});
  assert.deepEqual(room.counterSettings,{target:1});
  send('resetGameSettings');
  assert.deepEqual(room.counterSettings,{target:2});
  send('settings',{settings:{target:1}});
  send('start');
  assert.equal(playing(room,servers),true);
  const projection = visible(room,host.id,100,servers);
  assert.equal(Object.hasOwn(projection.round,'secret'),false);
  const root = {};
  registeredScreen(root,projection,'試験',client,clients.get(id).create(),{});
  assert.deepEqual(rendered,[['game-layout party-screen fixture-screen',0]]);
  assert.throws(()=>send('numberCard'),{status:400});
  assert.equal(room.round.total,0);
  const observer = join(room,'Observer',100);
  assert.throws(()=>action(room,observer,{
    type:'increment',game:id,scope:room.scope,round:room.round.id,version:room.round.version,
  },100,servers),{status:403});
  send('increment');
  assert.equal(playing(room,servers),false);
  assert.equal(snapshot(room,100,servers).detail.total,1);
});
