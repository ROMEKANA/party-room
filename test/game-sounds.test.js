import assert from 'node:assert/strict';
import {test} from 'node:test';
import {actionSound,isCurrentAction,publicSound} from '../web/game-sounds.js';
import {ADVANCED_MEMORY_BATTLE,BATTLE,CIRCLE,FOUR,JOB_BATTLE,MEMORY_BATTLE,NUMBER_CLASH,TIER,WEREWOLF} from '../web/games.js';

const state = (game, fields, playing = true, me = 'A') =>
  ({game,me,playing,round:{id:'match',...fields}});

test('all games and Tier modes have auditory feedback for public changes',()=>{
  const cases = [
    [TIER,{mode:1,phase:'vote'},{mode:1,phase:'turnResult',feedback:{correct:true}},'score'],
    [TIER,{mode:2,phase:'placement'},{mode:2,phase:'attemptResult'},'miss'],
    [TIER,{mode:3,phase:'input'},{mode:3,phase:'oral'},'reveal'],
    [TIER,{mode:4,phase:'placement'},{mode:4,phase:'result'},'finish',false],
    [CIRCLE,{round:1,phase:'reveal',flipped:0},{round:1,phase:'reveal',flipped:1},'reveal'],
    [BATTLE,{phase:'closing'},{phase:'review',previous:{turn:1,actions:{A:{kind:'charge',effects:[]}}}},'charge'],
    [JOB_BATTLE,{phase:'closing'},{phase:'review',previous:{turn:1,actions:{A:{effects:[{result:'heal',amount:1}]}}}},'heal'],
    [NUMBER_CLASH,{turn:1,phase:'reveal'},{turn:1,phase:'judgment',judgment:{duplicates:['A']}},'miss'],
    [FOUR,{turn:1,phase:'closing'},{turn:1,phase:'drop',animation:{drops:[{}]}},'drop'],
    [WEREWOLF,{phase:'night'},{phase:'discussion'},'day'],
    [WEREWOLF,{phase:'vote'},{phase:'voteResult',voteResult:{executed:'A'}},'hit'],
    [MEMORY_BATTLE,{turn:1,phase:'select',board:[null]},{phase:'reveal',effect:{kind:'trap',at:1200}},'hit'],
    [ADVANCED_MEMORY_BATTLE,{phase:'reveal',board:[20,20]},{phase:'reveal',effect:{kind:'bonus',value:20,at:1200}},'power'],
  ];
  for (const [game,before,after,expected,playing] of cases) {
    const previous = state(game,before);
    const next = state(game,after,playing);
    assert.equal(publicSound(next,previous),expected,game);
    assert.equal(publicSound(structuredClone(next),next),undefined,game);
    assert.equal(publicSound(next),undefined,game);
    assert.equal(publicSound(next,{...previous,me:'other session'}),undefined,game);
  }
});

test('private moves, werewolf roles and hidden memory bonuses never generate a public cue',()=>{
  const battle = state(JOB_BATTLE,{phase:'select',ownMove:{kind:'charge',sequence:1}});
  assert.equal(publicSound({...battle,round:{...battle.round,ownMove:{kind:'summon',sequence:2}}},battle),undefined);
  const wolf = state(WEREWOLF,{phase:'night',apparent:'wolf',knownWolves:['B'],logs:[],done:[]});
  assert.equal(publicSound({...wolf,round:{...wolf.round,action:{text:'A'},done:['B'],logs:[{private:true}]}},wolf),undefined);
  for (const action of ['wolfReveal','wolfNightAction','wolfDone','wolfVote']) {
    assert.equal(actionSound(WEREWOLF,action),undefined);
  }
  for (const value of [10,50,70]) {
    const selection = state(ADVANCED_MEMORY_BATTLE,{phase:'select',turn:2,board:[null],bonus:{value}});
    const effect = state(ADVANCED_MEMORY_BATTLE,{phase:'reveal',turn:2,board:[null],effect:{kind:'bonus',at:100,value},peek:{index:0,card:100}});
    assert.equal(publicSound(effect,selection),undefined);
  }
  const trapTurn = state(MEMORY_BATTLE,{phase:'select',turn:2,board:[null]});
  assert.equal(publicSound(state(MEMORY_BATTLE,{phase:'prepare',turn:3,board:[null]}),trapTurn),undefined);
});

test('the memory victory cue is not repeated when the final animation ends',()=>{
  const result = state(ADVANCED_MEMORY_BATTLE,{phase:'reveal',finalBoard:{},specialWin:true});
  assert.equal(publicSound(result,state(ADVANCED_MEMORY_BATTLE,{phase:'select'})),'specialWin');
  assert.equal(publicSound({...result,playing:false,round:{...result.round,phase:'result'}},result),undefined);
});

test('only the latest accepted timed selection is eligible for local feedback',()=>{
  const current = state(NUMBER_CLASH,{phase:'select',turn:2,own:{card:7,sequence:4}});
  const valid = (sequence,base = current.round)=>isCurrentAction(NUMBER_CLASH,'numberCard',{sequence},base,current);
  assert.equal(valid(4),true);
  assert.equal(valid(3),false);
  assert.equal(valid(4,{id:'match',turn:1}),false);
  assert.equal(valid(4,{id:'previous',turn:2}),false);
});
