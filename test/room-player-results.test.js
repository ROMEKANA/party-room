import test from 'node:test';
import assert from 'node:assert/strict';
import {roomPlayerEntries} from '../web/player-display.js';
import {clientGames} from '../web/core/game-registration.js';
import {CIRCLE,PERSONAL_QUIZ,WEREWOLF} from '../web/games.js';

const currentPlayers = [
  {id:'A',participation:'player',online:false,mark:'pending'},
  {id:'B',participation:'player',online:true,mark:'good',resultParticipant:true},
  {id:'C',participation:'spectator',online:true,mark:'done',spectator:true,resultParticipant:true},
];

test('the shared column dispatches attributes by phase, participation and game opt-in',()=>{
  const registration = {
    player(entry) {entry.roles.push('進行中');},
    playerOnResult(entry) {entry.roles.push('今回の役割'); entry.mark = 'turn';},
    playerOutsideRound(entry) {entry.score = 0;},
  };
  const view = {host:'A',players:currentPlayers,round:{},playing:true,roundPlayers:[{id:'B',mark:'turn'}]};
  const compact = state=>roomPlayerEntries(state,registration).map(({roles,score,mark})=>[roles,score,mark]);
  assert.deepEqual(compact(view),[
    [['ホスト','切断中','進行中'],undefined,'pending'],[['進行中'],undefined,'turn'],[['観戦者'],undefined,null],
  ]);
  assert.deepEqual(compact({...view,playing:false}),[
    [['ホスト','切断中'],0,null],[['今回の役割'],undefined,null],[['観戦者'],undefined,null],
  ]);
  assert.deepEqual(compact({...view,playing:false,round:null}),[
    [['ホスト','切断中'],0,null],[[],0,null],[['観戦者'],undefined,null],
  ]);
  const {player} = registration;
  assert.ok(roomPlayerEntries({...view,playing:false},{player}).every(entry=>
    !entry.roles.includes('進行中') && entry.mark === null));
});

test('incomplete public data falls back safely and private game display stays limited to play',()=>{
  const state = {host:'A',players:currentPlayers,round:{parent:0},playing:false};
  const entries = game=>roomPlayerEntries(state,clientGames.get(game));
  assert.deepEqual(entries(CIRCLE)[1].roles,[]);
  assert.deepEqual(entries(WEREWOLF)[1].roles,[]);
  assert.equal(entries(WEREWOLF)[1].dead,undefined);
  assert.deepEqual(entries(PERSONAL_QUIZ)[1].roles,[]);
  assert.equal(entries(PERSONAL_QUIZ)[1].score,'0点');
  assert.equal(entries(PERSONAL_QUIZ)[2].score,undefined);
});
