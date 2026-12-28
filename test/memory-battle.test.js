import test from 'node:test';
import assert from 'node:assert/strict';
import {MEMORY_CARDS,MEMORY_DEFAULTS,MEMORY_TRAP} from '../shared/games/memory-series/memory-battle-rules.js';
import {advanceMemoryBattle,drawMemoryCard,memoryRanking,memoryView,startMemoryBattle,submitMemoryCard,updateMemorySettings} from '../server/games/memory-series/memory-battle.js';

const present = new Set();
const noRandomness = ()=>0;
function openRound(ids,settings,boardPrefix) {
  const round = startMemoryBattle(ids,settings,0,undefined,noRandomness);
  round.board.splice(0,boardPrefix.length,...boardPrefix);
  advanceMemoryBattle(round,round.effect.until,present);
  advanceMemoryBattle(round,round.startsAt,present);
  return round;
}
function pick(round,id,index,now=round.startsAt) {
  submitMemoryCard(round,id,{index,turn:round.turn,step:round.open.length},now,present);
}
function settle(round,now=round.effect.until,random = noRandomness) {
  advanceMemoryBattle(round,now,present,random);
  if (round.phase === 'return') advanceMemoryBattle(round,round.effect.until,present,random);
  if (round.phase === 'prepare') advanceMemoryBattle(round,round.startsAt,present,random);
}

test('each percentile bucket and each independent draw uses the chosen card distribution',()=>{
  for (const [distribution,expected] of [
    ['weighted',[15,14,13,12,11,9,8,7,6,5]],
    ['uniform',Array(10).fill(10)],
  ]) {
    const draws = Array.from({length:100},(_,i)=>drawMemoryCard(distribution,()=>(i+.5)/100));
    assert.deepEqual(MEMORY_CARDS.map(({value})=>draws.filter(card=>card===value).length),expected);
  }
  for (const [size,hp] of [[4,50],[5,100],[6,500]]) {
    let calls = 0;
    const r = startMemoryBattle(['a','b'],{size,hp},0,undefined,()=>calls++%2 ? .999 : 0);
    assert.equal(calls,size**2);
    assert.equal(r.board.length,size**2);
    assert.deepEqual(r.hp,{a:hp,b:hp});
    assert.deepEqual(r.board.slice(0,3),[10,100,10]);
    assert.ok(memoryView(r).board.every(card=>card===null));
  }
  assert.deepEqual(updateMemorySettings(undefined,{}),MEMORY_DEFAULTS);
  for (const patch of [{size:7},{hp:49},{hp:550},{trapDamage:99},{distribution:'other'},{chain:1},{graceMs:800},{seconds:31}]) {
    assert.throws(()=>updateMemorySettings({},patch),{status:400});
  }
});

test('pairs hit each living opponent once, refill independently and restart the shared timer for a chain',()=>{
  const r = openRound(['a','b','c'],{},[50,50,100]);
  const firstEnd = r.endsAt;
  pick(r,'a',0,r.startsAt+500);
  assert.equal(r.endsAt,firstEnd);
  assert.throws(()=>pick(r,'a',0),{status:400});
  assert.throws(()=>pick(r,'c',1),{code:'memoryClosed'});
  pick(r,'a',1,r.startsAt+1000);
  assert.deepEqual(r.hp,{a:100,b:50,c:50});
  assert.deepEqual(memoryView(r).board.slice(0,3),[50,50,null]);
  let calls = 0;
  settle(r,r.effect.until,()=>calls++ ? .999 : 0);
  assert.equal(calls,2);
  assert.deepEqual(r.board.slice(0,3),[10,100,100]);
  assert.ok(memoryView(r).board.every(card=>card===null));
  assert.equal(r.board.length,25);
  assert.equal(memoryView(r).actor,'a');
  assert.equal(r.turn,2);
  assert.equal(r.endsAt-r.startsAt,30_000);
  assert.ok(r.endsAt>firstEnd);
});

test('a mismatch and a non-chaining pair rotate the actor, and only a pair replaces cards',()=>{
  const r = openRound(['a','b','c'],{chain:false},[20,30,20]);
  const original = [...r.board];
  pick(r,'a',0);
  pick(r,'a',1);
  assert.equal(r.effect.kind,'miss');
  assert.deepEqual(r.hp,{a:100,b:100,c:100});
  settle(r);
  assert.deepEqual(r.board,original);
  assert.equal(memoryView(r).actor,'b');
  pick(r,'b',0);
  pick(r,'b',2);
  settle(r);
  assert.equal(memoryView(r).actor,'c');
  assert.deepEqual(r.board.slice(0,3),[10,30,10]);
});

test('simultaneous eliminations share a rank and finish immediately after the attack is displayed',()=>{
  for (const ids of [['a','b'],['a','b','c']]) {
    const r = openRound(ids,{hp:50},[100,100]);
    pick(r,'a',0);
    pick(r,'a',1);
    assert.equal(r.winner,'a');
    assert.deepEqual(r.effect.eliminated,ids.slice(1));
    assert.throws(()=>pick(r,'a',2),{code:'memoryClosed'});
    settle(r);
    assert.equal(r.phase,'result');
    assert.ok(memoryView(r).board.every(card=>card===null));
    assert.deepEqual(memoryRanking(r),ids.map((id,i)=>({id,hp:i ? 0 : 50,rank:i ? 2 : 1})));
  }
});

test('an eliminated player can secretly replace a previously revealed card or an existing trap',()=>{
  const r = openRound(['a','b','c'],{hp:100,chain:false},[50,50,100,MEMORY_TRAP,20]);
  r.hp.b = 50;
  function turn(id,first,second) {
    pick(r,id,first);
    pick(r,id,second);
    settle(r);
  }
  turn('a',2,0);
  turn('b',0,2);
  turn('c',0,1);
  assert.equal(r.hp.b,0);
  turn('a',2,0);
  assert.equal(memoryView(r).actor,'b');
  pick(r,'b',2);
  assert.equal(r.board[2],MEMORY_TRAP);
  assert.equal(r.effect,null);
  assert.equal(memoryView(r).board[2],null);
  assert.equal(memoryView(r).actor,'c');
  advanceMemoryBattle(r,r.startsAt,present);
  turn('c',0,4);
  turn('a',0,4);
  assert.equal(memoryView(r).actor,'b');
  const before = [...r.board];
  pick(r,'b',2);
  assert.deepEqual(r.board,before);
});

test('traps of 0, 20 and 100 damage work on the first or second card with many traps or no pair',()=>{
  for (const trapDamage of [0,20,100]) {
    for (const second of [false,true]) {
      const r = openRound(['a','b','c'],{size:4,trapDamage},[50,...Array(15).fill(MEMORY_TRAP)]);
      if (second) pick(r,'a',0);
      pick(r,'a',1);
      assert.deepEqual(r.hp,{a:100-trapDamage,b:100,c:100});
      assert.equal(r.effect.kind,'trap');
      assert.equal(memoryView(r).board[1],MEMORY_TRAP);
      assert.throws(()=>pick(r,'a',3),{code:'memoryClosed'});
      settle(r);
      assert.equal(r.board[0],50);
      assert.equal(r.board[1],10);
      assert.deepEqual(r.board.slice(2),Array(14).fill(MEMORY_TRAP));
      assert.ok(memoryView(r).board.every(card=>card===null));
      assert.equal(memoryView(r).actor,'b');
    }
  }
});

test('timeouts put back the first card, skip trap placement, and respect the shared reception grace',()=>{
  const r = openRound(['a','b','c'],{seconds:1},[20,20]);
  const before = [...r.board];
  pick(r,'a',0,r.endsAt-1);
  const closesAt = r.endsAt+r.timing.graceMs;
  advanceMemoryBattle(r,r.endsAt,present);
  assert.equal(r.phase,'closing');
  advanceMemoryBattle(r,closesAt-1,present);
  assert.equal(memoryView(r).board[0],20);
  advanceMemoryBattle(r,closesAt,present);
  assert.equal(r.phase,'return');
  settle(r);
  assert.deepEqual(r.board,before);
  assert.equal(memoryView(r).actor,'b');
  r.hp.b=0;
  advanceMemoryBattle(r,r.endsAt+r.timing.graceMs,present);
  assert.equal(memoryView(r).actor,'c');
  assert.deepEqual(r.board,before);
});

test('an unlimited turn preserves the reveal, skips departed players, and skips eliminated players when traps are off',()=>{
  const r = openRound(['a','b','c','d'],{seconds:null,traps:false,chain:false},[50,50]);
  r.hp.b=50;
  const now = r.startsAt+1_000_000;
  advanceMemoryBattle(r,now,present);
  pick(r,'a',0,now);
  advanceMemoryBattle(r,now+100_000,present);
  assert.equal(memoryView(r).board[0],50);
  pick(r,'a',1,now+100_000);
  settle(r);
  assert.equal(r.hp.b,0);
  assert.equal(memoryView(r).actor,'c');
  advanceMemoryBattle(r,r.startsAt+100,new Set(['c']));
  assert.equal(memoryView(r).actor,'d');
});

test('a decisive trap preserves the original board and highlights only the trap',()=>{
  for (const size of [4,5,6]) {
    const ids = Array.from({length:{4:2,5:6,6:10}[size]},(_,index)=>'p'+index);
    const r = openRound(ids,{size,hp:50,trapDamage:50},[20,MEMORY_TRAP,MEMORY_TRAP]);
    const expected = [...r.board];
    for (const id of ids.slice(2)) r.hp[id] = 0;
    pick(r,ids[0],0);
    assert.equal(memoryView(r).finalBoard,undefined);
    pick(r,ids[0],1);
    const final = memoryView(r).finalBoard;
    assert.equal(final.winner,ids[1]);
    assert.equal(final.size,size);
    assert.deepEqual(final.highlight,[1]);
    assert.deepEqual(final.board,expected);
    assert.equal(final.players[0].hp,0);
    assert.equal(final.players[1].hp,50);
    assert.throws(()=>pick(r,ids[0],2),{code:'memoryClosed'});
    settle(r);
    assert.deepEqual(memoryView(r).finalBoard,final);
    assert.equal(r.hp[ids[1]],50);
  }
});
