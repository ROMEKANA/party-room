import test from 'node:test';
import assert from 'node:assert/strict';
import {checkSettingsPatch,restoreDeclaredSettings,settingChoices,settingDefaults} from '../shared/core/settings.js';
import {ROOM_SETTINGS} from '../shared/core/room-settings.js';
import {gameRegistry} from '../shared/core/game-registry.js';

test('declarations restore old settings and reject invalid updates atomically',()=>{
  assert.deepEqual(settingDefaults(ROOM_SETTINGS),{historyMinutes:120,readyMs:1000,graceMs:800});
  assert.deepEqual(restoreDeclaredSettings(ROOM_SETTINGS,{historyMinutes:60,readyMs:'750',graceMs:650,extra:true}),
    {historyMinutes:60,readyMs:1000,graceMs:800});
  assert.deepEqual(settingChoices(ROOM_SETTINGS[1]),[500,750,1000,1250,1500,1750,2000,2250,2500,2750,3000]);
  const fields = [
    {key:'time',type:'time',default:10,choices:[10,null]},
    {key:'player',type:'player',default:null,choices:({ids})=>[null,...ids],
      validate:(value,{values})=>values.time === null || value === null},
  ];
  const stored = {time:10,player:null};
  assert.deepEqual(checkSettingsPatch(fields,stored,{player:'a',time:null},{ids:['a']}),{values:{time:null,player:'a'}});
  assert.deepEqual(checkSettingsPatch(fields,stored,{player:'a'},{ids:['a']}),{invalidKey:'player'});
  assert.deepEqual(checkSettingsPatch(fields,stored,{unknown:true}),{invalidKey:'unknown'});
  assert.deepEqual(checkSettingsPatch(fields,stored,[]),{invalidPatch:true});
  assert.deepEqual(stored,{time:10,player:null});
});

test('registration requires explicit legacy coverage, unique IDs, and mandatory hooks',()=>{
  const entry = {id:'alpha',start:()=>{},history:{}};
  assert.equal(gameRegistry(['alpha','beta'],[entry],['beta'],['start']).get('alpha'),entry);
  assert.throws(()=>gameRegistry(['alpha'],[],[],['start']),/Missing game registration/);
  assert.throws(()=>gameRegistry(['alpha'],[entry,entry],[],['start']),/Duplicate/);
  assert.throws(()=>gameRegistry(['beta'],[entry],[],['start']),/unknown game/);
  assert.throws(()=>gameRegistry(['alpha'],[entry],[],['project']),/Missing project/);
  assert.throws(()=>gameRegistry(['alpha'],[entry],['alpha'],['start']),/Duplicate/);
});
