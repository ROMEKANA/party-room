import test from 'node:test';
import assert from 'node:assert/strict';
import {ADVANCED_MEMORY_DEFAULTS,MEMORY_CARDS,MEMORY_DEFAULTS,MEMORY_TRAP as trap} from '../shared/games/memory-series/memory-battle-rules.js';
import {advanceMemoryBattle,memoryRanking,memoryView,startMemoryBattle,submitMemoryCard,updateMemorySettings} from '../server/games/memory-series/memory-battle.js';

const present = new Set();
const zero = ()=>0;
const tick = (round,now,departed = present,random = zero)=>advanceMemoryBattle(round,now,departed,random);
const actor = round=>round.ids[round.actorIndex];

function game(board,settings = {},ids = ['a','b','c']) {
  const round = startMemoryBattle(ids,settings,0,undefined,zero,true);
  round.board.splice(0,board.length,...board);
  tick(round,round.effect.until);
  useTimer(round);
  return round;
}

function useTimer(round) {
  if (round.phase === 'prepare') tick(round,round.startsAt);
}

function pick(round,index,now = round.startsAt) {
  const id = actor(round);
  const {turn,step} = memoryView(round,id);
  submitMemoryCard(round,id,{index,turn,step},now,present,zero);
}

function match(round,first = 0,second = 1) {
  pick(round,first);
  pick(round,second);
  assert.equal(round.effect.kind,'pair');
  tick(round,round.effect.until);
  useTimer(round);
}

function settle(round,random = zero) {
  if (round.phase === 'reveal') tick(round,round.effect.until,present,random);
  if (round.phase === 'return') tick(round,round.effect.until,present,random);
  useTimer(round);
}

test('advanced defaults only change starting HP and ordinary attack can end the game before every bonus',()=>{
  assert.deepEqual(ADVANCED_MEMORY_DEFAULTS,{...MEMORY_DEFAULTS,hp:150});
  assert.deepEqual(updateMemorySettings(undefined,{},true),ADVANCED_MEMORY_DEFAULTS);
  assert.equal(updateMemorySettings(undefined,{}).hp,100);
  for (const {value} of MEMORY_CARDS) {
    const round = game([value,value,trap,100],{hp:150},['a','b']);
    round.hp.a = 20;
    round.hp.b = value;
    pick(round,0);
    pick(round,1);
    assert.equal(round.phase,'result',value+' damage should end the game immediately');
    assert.deepEqual(round.board.slice(0,4),[10,10,trap,100]);
    assert.equal(round.hp.a,20);
    assert.equal(round.winner,'a');
    assert.equal(round.specialWin,undefined);
    assert.equal(memoryView(round,'a').bonus,null);
    assert.ok(memoryView(round,'a').board.every(card=>card === null));
  }
});

test('private peek shows traps only to the actor, and public removal replaces that position separately',()=>{
  const round = game([10,10,trap,20,20,30]);
  match(round);
  assert.equal(memoryView(round,'a').bonus.value,10);
  assert.deepEqual(round.board.slice(0,3),[10,10,trap]);
  assert.throws(()=>pick(round,1),{status:400});
  pick(round,2);
  assert.deepEqual(memoryView(round,'a').peek,{index:2,card:trap});
  for (const viewer of ['b','spectator']) {
    const view = memoryView(round,viewer);
    assert.equal(view.peek,undefined);
    assert.deepEqual(view.board.slice(0,3),[10,10,null]);
  }
  settle(round);
  assert.equal(round.board[2],trap);
  assert.equal(memoryView(round,'a').peek,undefined);
  match(round,3,4);
  pick(round,2);
  assert.equal(memoryView(round,'spectator').board[2],trap);
  assert.deepEqual(round.hp,{a:150,b:120,c:120});
  settle(round,()=>.999);
  assert.deepEqual(round.board.slice(2,6),[100,100,100,30]);
});

test('a swap uses one timeout, hides both positions and is atomic on cancellation or departure',()=>{
  for (const outcome of ['complete','timeout','leave']) {
    const round = game([50,50,trap,40,100],{seconds:1});
    const previous = {turn:round.turn,step:0,index:2};
    match(round);
    assert.throws(()=>submitMemoryCard(round,'a',previous,round.startsAt,present),{code:'memoryClosed'});
    const deadline = round.endsAt;
    pick(round,2);
    assert.equal(round.endsAt,deadline);
    assert.equal(memoryView(round,'a').bonus.first,2);
    assert.equal(memoryView(round,'b').bonus.first,undefined);
    assert.equal(memoryView(round,'b').step,0);
    assert.throws(()=>pick(round,2),{status:400});
    assert.deepEqual(round.board.slice(2,5),[trap,40,100]);
    if (outcome === 'complete') {
      tick(round,deadline);
      pick(round,3,round.closesAt-1);
      assert.deepEqual(round.board.slice(2,5),[40,trap,100]);
      assert.deepEqual(memoryView(round,'b').board.slice(2,5),[null,null,null]);
    } else {
      const departed = outcome === 'leave' ? new Set(['a']) : present;
      tick(round,deadline+round.timing.graceMs,departed);
      assert.deepEqual(round.board.slice(2,5),[trap,40,100]);
      assert.equal(round.special.selection,null);
    }
    if (outcome === 'leave') tick(round,round.effect.until,new Set(['a']));
    else settle(round);
    assert.deepEqual(round.board.slice(0,2),[10,10]);
    assert.equal(actor(round),outcome === 'leave' ? 'b' : 'a');
  }
});

test('barriers block a full opposing attack, expire at the next own hand end, and refresh on reacquisition',()=>{
  const round = game([30,30,40,40,20,70,30,30,trap],{chain:false});
  match(round);
  assert.deepEqual(memoryView(round,'b').barriers,['a']);
  settle(round);
  match(round,2,3);
  assert.deepEqual(round.hp,{a:150,b:150,c:80});
  assert.deepEqual(memoryView(round,'a').barriers,[]);
  settle(round);

  for (const refresh of [false,true]) {
    const r = game([30,30,20,70,30,30,trap],{chain:false},['a','b']);
    match(r);
    settle(r);
    pick(r,2); pick(r,3); settle(r);
    assert.equal(actor(r),'a');
    assert.equal(r.special.barriers.a,1);
    if (refresh) {
      match(r,4,5);
      settle(r);
      assert.equal(r.special.barriers.a,1);
    } else {
      pick(r,2); pick(r,3); settle(r);
      assert.equal(r.special.barriers.a,undefined);
    }
  }

  const renewed = game([30,30,20,70,30,30,trap],{},['a','b']);
  match(renewed); settle(renewed);
  pick(renewed,2); pick(renewed,3); settle(renewed);
  pick(renewed,2); pick(renewed,3); settle(renewed);
  assert.equal(renewed.special.barriers.a,1);
  match(renewed,4,5); settle(renewed);
  assert.equal(renewed.special.barriers.a,2);
  pick(renewed,6); settle(renewed);
  assert.equal(renewed.hp.a,150);
  assert.equal(actor(renewed),'b');
  assert.deepEqual(memoryView(renewed,'b').barriers,[]);

  for (const trapDamage of [0,20,100]) {
    const r = game([30,30,30,30,trap],{trapDamage});
    match(r); settle(r);
    match(r,2,3); settle(r);
    assert.equal(memoryView(r,'a').hand,1);
    pick(r,4);
    assert.equal(r.hp.a,150);
    assert.deepEqual(r.effect.blocked,trapDamage ? ['a'] : undefined);
    settle(r);
    assert.equal(actor(r),'b');
    assert.deepEqual(memoryView(r,'b').barriers,trapDamage ? [] : ['a']);
  }
});

test('healing is capped and a living player can plant and step on a trap even with eliminated placement off',()=>{
  const r = game([40,40,70,70,100,20],{traps:false});
  r.hp.a = 125;
  match(r);
  assert.equal(r.hp.a,150);
  settle(r);
  match(r,2,3);
  pick(r,4);
  assert.equal(r.board[4],trap);
  assert.equal(memoryView(r,'b').board[4],null);
  settle(r);
  pick(r,4);
  assert.equal(r.hp.a,130);
  settle(r);
  assert.equal(r.board[4],10);
  assert.equal(actor(r),'b');
});

test('all traps are replaced by independent draws and shuffle changes positions only once after refill',()=>{
  const cleared = game([80,80,trap,20,trap,30]);
  match(cleared);
  assert.deepEqual(memoryView(cleared,'b').board.slice(0,6),[80,80,trap,null,trap,null]);
  const draws = [0,.999,0,0];
  settle(cleared,()=>draws.shift());
  assert.deepEqual(cleared.board.slice(0,6),[10,10,10,20,100,30]);
  assert.equal(draws.length,0);
  const empty = game([80,80,20,30]);
  match(empty);
  assert.deepEqual(empty.effect.replaced,[]);
  let drawsWithoutTraps = 0;
  settle(empty,()=>{drawsWithoutTraps++;return 0;});
  assert.equal(drawsWithoutTraps,2);

  const r = game([60,60,90,trap,40,90,trap],{hp:200});
  match(r); settle(r);
  pick(r,2); pick(r,4); pick(r,5);
  tick(r,r.effect.until);
  const before = [...r.board];
  assert.deepEqual(r.special.pair,[2,5]);
  const afterRefill = [...before];
  afterRefill[2] = afterRefill[5] = 100;
  let calls = 0;
  settle(r,()=>calls++ < 2 ? .999 : 0);
  assert.equal(calls,r.board.length+1);
  assert.deepEqual(r.board,[...afterRefill.slice(1),afterRefill[0]]);
  assert.equal(r.board.filter(value=>value === trap).length,2);
  assert.ok(memoryView(r,'b').board.every(card=>card === null));
});

test('60 supports a two-card match, either third-card match, three misses, each trap and timeouts',()=>{
  for (const [cards,pair,kind] of [
    [[30,30,40],[2,3],'pair'],[[30,40,30],[2,4],'pair'],[[40,30,30],[3,4],'pair'],
    [[20,30,40],[],'miss'],[[trap,30,40],[],'trap'],[[30,trap,40],[],'trap'],[[30,40,trap],[],'trap'],
  ]) {
    const r = game([60,60,...cards]);
    match(r); settle(r);
    assert.deepEqual(memoryView(r,'b').extra,['a']);
    const deadline = r.endsAt;
    for (const index of [2,3,4]) {
      if (r.phase === 'reveal') break;
      pick(r,index);
      assert.equal(r.endsAt,deadline);
    }
    assert.equal(r.effect.kind,kind);
    assert.deepEqual(r.special.pair,pair);
    assert.deepEqual(memoryView(r,'b').extra,[]);
    if (kind === 'pair') tick(r,r.effect.until);
    settle(r);
    for (const [offset,card] of cards.entries()) {
      assert.equal(r.board[offset+2],pair.includes(offset+2) || card === trap ? 10 : card);
    }
    assert.equal(actor(r),kind === 'pair' ? 'a' : 'b');
  }
  for (const chain of [false,true]) {
    const r = game([60,60,20,40,60,60,30],{chain,seconds:1},['a','b']);
    match(r); settle(r);
    if (!chain) {
      assert.equal(actor(r),'b');
      pick(r,2); pick(r,3); settle(r);
    }
    assert.equal(actor(r),'a');
    match(r,4,5); settle(r);
    if (!chain) {pick(r,2); pick(r,3); settle(r);}
    assert.deepEqual(memoryView(r,'b').extra,['a']);
    pick(r,2); pick(r,3);
    tick(r,r.endsAt+r.timing.graceMs);
    assert.equal(r.effect.kind,'timeout');
    settle(r);
    assert.deepEqual(memoryView(r,'b').extra,[]);
    assert.equal(actor(r),'b');
  }
});

test('the 100 check is distinct from ordinary flips and handles success, failure, traps and timeout with 60',()=>{
  for (const [outcome,card] of [['success',100],['failure',40],['trap',trap],['timeout',100]]) {
    for (const needsThird of [false,true]) {
      const r = game([60,60,100,needsThird ? 20 : 100,100,card],{hp:500,seconds:1},['a','b','c','d','e']);
      r.hp.e = 40;
      match(r); settle(r);
      r.special.barriers.c = 2;
      pick(r,2); pick(r,3);
      if (needsThird) pick(r,4);
      assert.equal(r.effect.kind,'pair');
      assert.deepEqual(r.hp,{a:500,b:340,c:440,d:340,e:0});
      assert.deepEqual(memoryView(r,'b').extra,[]);
      const pair = [...r.special.pair];
      tick(r,r.effect.until); useTimer(r);
      assert.equal(memoryView(r,'a').bonus.value,100);
      assert.throws(()=>pick(r,3),{status:400});
      if (outcome === 'timeout') {
        tick(r,r.endsAt+r.timing.graceMs);
        assert.equal(r.effect.specialWin,false);
        assert.equal(memoryView(r,'b').board[5],null);
      } else {
        pick(r,5);
        assert.equal(memoryView(r,'b').board[5],card);
        assert.equal(r.effect.specialWin,outcome === 'success');
        assert.throws(()=>pick(r,6),{code:'memoryClosed'});
      }
      settle(r);
      for (const index of pair) assert.equal(r.board[index],10);
      assert.equal(r.board[3],needsThird ? 20 : 10);
      assert.equal(r.board[5],card);
      assert.ok(memoryView(r,'b').board.every(value=>value === null));
      if (outcome === 'success') {
        assert.equal(r.phase,'result');
        assert.equal(r.winner,'a');
        assert.deepEqual(memoryRanking(r).map(({id,rank})=>[id,rank]),
          [['a',1],['b',2],['c',2],['d',2],['e',5]]);
      } else {
        assert.equal(r.winner,null);
        assert.equal(actor(r),'a');
      }
    }
  }
});

test('an attack on the third flip highlights only its matching pair',()=>{
  const round = game([60,60,20,30,20,trap],{hp:150},['a','b']);
  round.hp.b = 80;
  match(round);
  settle(round);
  pick(round,2);
  pick(round,3);
  const decisiveBoard = [...round.board];
  pick(round,4);
  const final = memoryView(round,'b').finalBoard;
  assert.deepEqual(final.highlight,[2,4]);
  assert.deepEqual(final.board,decisiveBoard);
  assert.equal(final.winner,'a');
  assert.equal(final.specialWin,false);
  assert.equal(final.players[1].hp,0);
});
