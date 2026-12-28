import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceWar,compareWarCards,startWar,submitWarCard,warOutcome,warView} from '../server/games/black-white-war/black-white-war.js';
import {WAR_CARDS,WAR_DEFAULTS,warColor} from '../shared/games/black-white-war/black-white-war-rules.js';
import {publicSound} from '../web/game-sounds.js';
import {BLACK_WHITE_WAR} from '../web/games.js';

const ids = ['黒猫','白猫'];
const timing = {readyMs:500,graceMs:400};
const submit = (round,index,card,now)=>submitWarCard(round,ids[index],{
  turn:round.turn,number:round.number,stage:round.stage,card,
},now);

test('white and black war comparison covers all 64 ordered card pairs',()=>{
  for (const left of WAR_CARDS) {
    for (const right of WAR_CARDS) {
      const expected = left === right ? 0 :
        (left === 1 && right === 8 || left > right && !(left === 8 && right === 1)) ? 1 : -1;
      assert.equal(compareWarCards(left,right),expected,left+' vs '+right);
    }
  }
});

test('match outcomes prioritize total wins and break ties only for a sole 1 against 8',()=>{
  const rounds = cards=>cards.map(cards=>({cards}));
  assert.equal(warOutcome(ids,[5,3],rounds([[8,1]])).winner,ids[0]);
  assert.deepEqual(warOutcome(ids,[4,4],rounds([[8,1]])),
    {winner:ids[1],draw:false,reason:'one-beats-eight'});
  assert.equal(warOutcome(ids,[4,4],rounds([[8,1],[1,8]])).winner,null);
  assert.equal(warOutcome(ids,[0,0],rounds([[1,1],[8,8]])).winner,null);
});

test('alternating play draws either starter, rotates and keeps at least one legal opposite-color card',()=>{
  for (const draw of [0,.9999]) {
    const round = startWar(ids,{...WAR_DEFAULTS,oppositeOnly:true},0,timing,()=>draw);
    assert.equal(round.firstIndex,draw === 0 ? 0 : 1);
    for (let number=1;number<=WAR_CARDS.length;number++) {
      const first = (number-1+(draw === 0 ? 0 : 1)) % 2;
      const second = 1-first;
      let now = round.startsAt;
      assert.equal(round.firstIndex,first);
      assert.equal(round.number,number);
      assert.equal(round.endsAt-now,20_000);
      advanceWar(round,now);
      const firstCard = round.unused[first][0];
      const firstTurn = round.turn;
      submit(round,first,firstCard,now);
      advanceWar(round,now);
      assert.throws(()=>submit(round,first,firstCard,now));
      advanceWar(round,round.closesAt);
      const response = warView(round,ids[second]);
      const firstColor = warColor(firstCard);
      assert.deepEqual(response.colors,first === 0 ? [firstColor,null] : [null,firstColor]);
      assert.equal(response.own,null);
      assert.deepEqual(response.choosing,[ids[second]]);
      assert.deepEqual(response.legal,round.unused[second].filter(card=>warColor(card) !== firstColor));
      assert.ok(response.legal.length);
      assert.equal(round.startsAt,now+timing.graceMs+timing.readyMs);
      assert.equal(round.endsAt-round.startsAt,20_000);
      now = round.startsAt;
      advanceWar(round,now);
      assert.throws(()=>submitWarCard(round,ids[second],{turn:firstTurn,number,stage:'first',card:response.legal[0]},now));
      const sameColor = round.unused[second].find(card=>warColor(card) === firstColor);
      if (sameColor) assert.throws(()=>submit(round,second,sameColor,now),{code:'warInvalid'});

      // With no committed choice, the timeout selects from all legal cards.
      advanceWar(round,round.endsAt+timing.graceMs,undefined,()=>draw);
      assert.equal(round.cards[second],draw === 0 ? response.legal[0] : response.legal.at(-1));
      assert.equal(round.phase,'reveal');
      assert.equal(round.wins[0]+round.wins[1]+round.draws,number-1);
      advanceWar(round,round.phaseUntil);
      assert.equal(round.phase,'judgment');
      assert.equal(round.wins[0]+round.wins[1]+round.draws,number);
      assert.equal(round.draws,0);
      advanceWar(round,round.phaseUntil);
    }
    assert.equal(round.phase,'result');
    assert.deepEqual(round.unused,[[],[]]);
    for (const i of [0,1]) assert.deepEqual(round.rounds.map(row=>row.cards[i]).sort((a,b)=>a-b),WAR_CARDS);
  }
});

test('the last card waits for manual confirmation even after a majority of rounds is won',()=>{
  const round = startWar(ids,{...WAR_DEFAULTS,mode:'sealed',seconds:null},0,timing);
  const right = [1,8,2,3,4,5,6,7];
  for (const number of WAR_CARDS) {
    const now = round.startsAt+500_000;
    advanceWar(round,now);
    assert.equal(round.phase,'select');
    if (number === 8) assert.ok(round.wins[0] > 4);
    submit(round,0,number,now);
    submit(round,1,right[number-1],now);
    advanceWar(round,now);
    advanceWar(round,round.closesAt);
    advanceWar(round,round.phaseUntil);
    assert.equal(Object.hasOwn(warView(round,ids[1]),'rounds'),false);
    advanceWar(round,round.phaseUntil);
  }
  assert.equal(round.phase,'result');
  assert.deepEqual(round.wins,[6,1]);
  assert.equal(round.draws,1);
  assert.equal(round.outcome.winner,ids[0]);
});

test('public sound follows public colors and judgment without looking at hidden cards or replaying the result',()=>{
  const round = startWar(ids,{...WAR_DEFAULTS,mode:'sealed'},0,timing);
  const view = (me,playing=true)=>({game:BLACK_WHITE_WAR,me,playing,round:warView(round,me)});
  const now = round.startsAt;
  advanceWar(round,now);
  const started = view(ids[1]);
  submit(round,0,1,now);
  assert.equal(publicSound(view(ids[1]),started),undefined);
  submit(round,1,8,now);
  advanceWar(round,now);
  advanceWar(round,round.closesAt);
  const revealing = view(ids[1]);
  assert.equal(publicSound(revealing,started),'reveal');
  advanceWar(round,round.phaseUntil);
  assert.equal(publicSound(view(ids[1]),revealing),'miss');
  const judged = view('観戦');
  assert.equal(publicSound(judged,{...revealing,me:'観戦'}),'score');
  round.phase = 'result';
  round.outcome = {winner:ids[0],draw:false};
  const result = view('観戦',false);
  assert.equal(publicSound(result,judged),'finish');
  assert.equal(publicSound(result,result),undefined);
});
