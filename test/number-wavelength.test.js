import test from 'node:test';
import assert from 'node:assert/strict';
import {displayedPlayers} from '../scripts/test-support/player-display.mjs';
import {harness} from '../scripts/test-support/online.mjs';
import {NUMBER_WAVELENGTH,cardText,checkedTopic,WAVELENGTH_FIELDS} from '../shared/games/number-wavelength/settings.js';
import {TURN_SECONDS_CHOICES} from '../shared/core/time-settings.js';
import {TOPICS} from '../server/games/number-wavelength/topics.js';
import {cardGroups} from '../web/games/number-wavelength/board.js';

async function ok(player,operation,fields) {
  const reply = await player.send(operation,fields);
  assert.equal(reply.status,200,operation+' '+(reply.error ?? ''));
  return reply.state;
}

async function setup(settings,{count = 2,observer = count < 10} = {}) {
  const h = harness();
  const players = [];
  for (let i = 0; i < count; i++) players.push(await h.join('Player'+i));
  const [host,guest] = players;
  const watch = observer ? await h.join('Observer') : null;
  if (watch) await ok(host,'participation',{player:watch.name,spectating:true});
  await ok(host,'browse',{choice:NUMBER_WAVELENGTH});
  await ok(host,'choose',{choice:NUMBER_WAVELENGTH});
  if (settings) await ok(host,'settings',{settings});
  return {h,host,guest,players,watch};
}

function fixNumbers(h,numbers) {
  const state = h.raw();
  for (const [index,card] of state.round.cards.entries()) card.number = numbers[index];
  h.sqlite.prepare('UPDATE room SET state = ?, revision = revision+1').run(JSON.stringify(state));
}
const pick = (round,card)=>({card:card.id,turn:round.clock.turn,epoch:round.epoch});

async function at(h,player,time,keep = []) {
  let {at:now} = await player.get();
  while (time - now > 12_000) {
    h.advance(12_000);
    now += 12_000;
    await Promise.all([player,...keep].map(p=>p.get()));
  }
  h.advance(time - now);
  return player.state();
}

async function reveal(h,player,number) {
  let {round} = await player.state();
  ({round} = await at(h,player,round.clock.startsAt));
  return ok(player,'wavelengthReveal',pick(round,round.cards.find(card=>card.number === number && card.owner === player.name)));
}

test('declared settings, all 100 topics and exact Unicode answer bounds',async t=>{
  assert.equal(TOPICS.length,100);
  assert.equal(new Set(TOPICS.map(value=>value.topic)).size,100);
  assert.ok(TOPICS.every(checkedTopic));
  assert.deepEqual(TOPICS[0],{topic:'動物の大きさ',lowLabel:'小さい',highLabel:'大きい'});
  assert.deepEqual(TOPICS.at(-1),{topic:'人生で大切にしたいこと',lowLabel:'重要でない',highLabel:'重要'});
  for (const input of ['\u3164\u200b\u3000','　 \t','\u2800','\u200c']) assert.equal(cardText(input),null);
  assert.equal(cardText('🐘'.repeat(20)),'🐘'.repeat(20));
  assert.equal(cardText('🐘'.repeat(21)),null);
  assert.equal(cardText('10！🐘'),'10！🐘');
  const {h,host,guest,watch} = await setup();
  t.after(()=>h.sqlite.close());
  const {wavelengthSettings} = await host.state();
  assert.deepEqual(wavelengthSettings,{mode:'topic',lifeMode:'challenge',lives:3,cardsPerPlayer:1,setter:null,
    answerSeconds:60,revealSeconds:60});
  for (const key of ['answerSeconds','revealSeconds']) {
    assert.deepEqual(WAVELENGTH_FIELDS.find(field=>field.key === key).choices,TURN_SECONDS_CHOICES);
  }
  for (const settings of [{cardsPerPlayer:4},{lives:0},{lives:11},{mode:'other'},{revealSeconds:180},
      {setter:watch.name},{answerSeconds:'60'},{other:10}]) {
    assert.equal((await host.send('settings',{settings})).status,400);
  }
  assert.notEqual((await guest.send('settings',{settings:{lives:10}})).status,200);
  await ok(host,'settings',{settings:{mode:'telepathy',lifeMode:'endless',lives:10,answerSeconds:null,revealSeconds:null}});
  assert.equal((await guest.state()).wavelengthSettings.revealSeconds,null);
  assert.ok(WAVELENGTH_FIELDS.filter(field=>field.visibleWhen).every(field=>
    !field.visibleWhen({values:{mode:'telepathy'}}) && field.visibleWhen({values:{mode:'topic'}})));
});

for (const count of [2,10]) for (const cardsPerPlayer of [1,2,3]) {
  test('unique cards and visibility with '+count+' players and '+cardsPerPlayer+' cards each',async t=>{
    const {h,host,players,watch} = await setup({mode:'telepathy',cardsPerPlayer},{count});
    t.after(()=>h.sqlite.close());
    const started = await ok(host,'start');
    assert.equal(started.round.phase,'reveal');
    assert.equal(started.round.topic,undefined);
    assert.equal(started.round.candidate,undefined);
    const cards = h.raw().round.cards;
    assert.equal(cards.length,count * cardsPerPlayer);
    assert.equal(new Set(cards.map(card=>card.number)).size,cards.length);
    assert.equal(new Set(cards.map(card=>card.id)).size,cards.length);
    assert.ok(cards.every(card=>card.number >= 1 && card.number <= 100));
    for (const viewer of [...players,...(watch ? [watch] : [])]) {
      const {round} = await viewer.state();
      assert.deepEqual(round.cards.map(card=>card.id),cards.map(card=>card.id));
      assert.ok(round.cards.every(card=>Object.hasOwn(card,'number') === (card.owner === viewer.name)));
    }
  });
}

test('topic access, partial answers, early submission, blank cards and exact result ordering',async t=>{
  const {h,host,guest,watch} = await setup({cardsPerPlayer:3,setter:'Player0',revealSeconds:null});
  t.after(()=>h.sqlite.close());
  let {round} = await ok(host,'start');
  assert.equal(round.phase,'topic');
  assert.deepEqual(h.raw().round.cards,[]);
  assert.ok(round.candidate);
  assert.equal((await guest.state()).round.candidate,undefined);
  assert.equal((await watch.state()).round.candidate,undefined);
  assert.equal((await guest.send('wavelengthReroll')).status,403);
  const previousTopic = round.candidate.topic;
  ({round} = await ok(host,'wavelengthReroll'));
  assert.notEqual(round.candidate.topic,previousTopic);
  assert.equal((await host.send('wavelengthTopic',{source:'custom',topic:{topic:'　',lowLabel:'低',highLabel:'高'}})).status,400);
  const custom = {topic:'動物',lowLabel:'小',highLabel:'大'};
  ({round} = await ok(host,'wavelengthTopic',{source:'custom',topic:custom}));
  assert.deepEqual(round.topic,custom);
  assert.equal(round.clock.endsAt - round.clock.startsAt,180_000);
  assert.equal(round.cards.length,3);
  assert.deepEqual((await watch.state()).round.cards,[]);
  fixNumbers(h,[50,30,40,90,10,20]);
  ({round} = await at(h,host,round.clock.startsAt));
  const answer = Object.fromEntries(round.cards.map(card=>[card.id,'🐘! 100']));
  const options = {turn:round.clock.turn,answers:answer};
  assert.equal((await host.send('wavelengthAnswer',{...options,automatic:true})).code,'wavelengthEarly');
  assert.equal((await host.send('wavelengthAnswer',{turn:round.clock.turn,answers:{}})).status,400);
  assert.equal((await host.send('wavelengthAnswer',{...options,answers:{...answer,[round.cards[0].id]:'a'.repeat(21)}})).status,400);
  ({round} = await ok(host,'wavelengthAnswer',options));
  assert.deepEqual(round.cards,[]);
  assert.deepEqual(round.done,[host.name]);
  assert.ok(!JSON.stringify(await guest.state()).includes('🐘'));
  assert.ok(!JSON.stringify(await watch.state()).includes('🐘'));
  assert.notEqual((await host.send('wavelengthAnswer',options)).status,200);
  ({round} = await at(h,guest,round.clock.endsAt,[host,watch]));
  assert.equal(round.clock.phase,'closing');
  const [blank,first,second] = round.cards;
  ({round} = await ok(guest,'wavelengthAnswer',{turn:round.clock.turn,automatic:true,answers:{
    [blank.id]:'\u3164', [first.id]:'数字だけOK 1', [second.id]:'!！',
  }}));
  assert.equal(round.phase,'reveal');
  assert.equal(round.lives,2);
  assert.equal(round.cards.find(card=>card.id === blank.id).status,'unanswered');
  assert.equal((await watch.state()).round.cards.find(card=>card.id === blank.id).number,undefined);
  assert.equal(cardGroups(round,guest.name).own.at(-1).id,blank.id);
  ({round} = await at(h,guest,round.clock.startsAt));
  assert.equal((await guest.send('wavelengthReveal',pick(round,blank))).status,409);
  assert.equal((await watch.send('wavelengthReveal',pick(round,first))).status,403);
  await reveal(h,guest,10);
  await reveal(h,guest,20);
  await reveal(h,host,50);
  await reveal(h,host,30);
  const final = await reveal(h,host,40);
  assert.equal(final.round.phase,'result');
  assert.equal(final.round.success,true);
  assert.equal(final.round.lives,1);
  assert.deepEqual(displayedPlayers(final).filter(p=>p.roles.includes('お題決定者')).map(p=>p.id),[host.name]);
  assert.ok(displayedPlayers(final).every(p=>p.mark === null));
  assert.deepEqual(cardGroups(final.round,null).played.map(card=>[card.number,card.mistake,card.status]),
    [[10,false,'revealed'],[20,false,'revealed'],[50,false,'revealed'],[30,true,'revealed'],[40,false,'revealed'],[90,false,'unanswered']]);
  const history = (await watch.history(final.round.id)).record;
  assert.equal(history.mode,'topic');
  assert.deepEqual(history.events.map(event=>event.kind),['unanswered','mistake']);
  assert.deepEqual(history.revealed,final.round.revealed);
  assert.deepEqual(history.cards,final.round.cards);
  assert.equal((await host.history()).record.length,1);
  assert.deepEqual(final.wavelengthScore,{clears:1,total:1});
  await ok(host,'backSettings');
  assert.deepEqual((await host.state()).wavelengthScore,{clears:1,total:1});
  const next = await ok(host,'start');
  assert.equal((await guest.state()).round.setter,guest.name);
  assert.deepEqual(displayedPlayers(next).filter(p=>p.roles.includes('お題決定者')).map(p=>p.id),[guest.name]);
  assert.equal((await host.send('wavelengthReveal',{card:first.id},final.round)).status,409);
  await ok(host,'lobby');
  await ok(host,'browse',{choice:NUMBER_WAVELENGTH});
  const reset = await ok(host,'choose',{choice:NUMBER_WAVELENGTH});
  assert.deepEqual(reset.wavelengthScore,{clears:0,total:0});
  assert.equal(reset.wavelengthHasPrevious,false);
});

test('same-window publishes serialize, repeat IDs are idempotent, and timeout resets only the clock',async t=>{
  const {h,host,guest,watch} = await setup({mode:'telepathy',lifeMode:'endless',lives:1,
    revealSeconds:1,cardsPerPlayer:2});
  t.after(()=>h.sqlite.close());
  let {round} = await ok(host,'start');
  fixNumbers(h,[50,30,40,35]);
  const state = await at(h,host,round.clock.startsAt);
  round = state.round;
  const other = await guest.state();
  const request = (player,number,view)=>({
    id:crypto.randomUUID(),type:'wavelengthReveal',game:state.game,scope:state.scope,round:round.id,
    version:view.version,...pick(view,view.cards.find(card=>card.number === number && card.owner === player.name)),
  });
  const call = (player,body)=>h.req('action',body,player.token);
  const a = request(host,50,round), b = request(guest,40,other.round);
  const accepted = await Promise.all([call(host,a),call(guest,b)]);
  assert.deepEqual(accepted.map(reply=>reply.status),[200,200]);
  let visible = await watch.state();
  const cards = visible.round.revealed.map(id=>visible.round.cards.find(card=>card.id === id));
  assert.equal(cards.length,2);
  assert.equal(cards[0].mistake,false);
  assert.equal(cards[1].mistake,cards[1].number < cards[0].number);
  assert.equal((await call(host,a)).status,200);
  assert.equal((await call(host,{...a,id:crypto.randomUUID()})).status,409);
  const before = visible.round.lives;
  const stale = request(host,30,await host.state().then(s=>s.round));
  visible = await at(h,watch,visible.round.clock.endsAt);
  assert.equal(visible.round.lives,before);
  ({round} = await at(h,watch,visible.round.clock.closesAt));
  assert.equal(round.lives,before - 1);
  assert.equal(round.revealed.length,2);
  assert.equal(round.phase,'reveal');
  assert.equal(round.epoch,1);
  assert.equal((await call(host,stale)).status,409);
  assert.equal((await watch.state()).round.lives,before - 1);
  await reveal(h,host,30);
  const final = await reveal(h,guest,35);
  assert.equal(final.round.phase,'result');
  assert.equal(final.round.success,false);
  assert.ok(final.round.lives <= 0);
  assert.ok(displayedPlayers(final).every(p=>!p.roles.includes('お題決定者')));
  assert.equal((await watch.history()).record.length,1);
  const next = await ok(host,'start');
  assert.ok(displayedPlayers(next).every(p=>!p.roles.includes('お題決定者')));
});

test('the final mistake loses at zero, and empty or interrupted challenge results keep their status',async t=>{
  const fixture = await setup({mode:'telepathy',lives:1,revealSeconds:null});
  const {h,host,guest} = fixture;
  t.after(()=>h.sqlite.close());
  await ok(host,'start');
  fixNumbers(h,[50,30]);
  await reveal(h,host,50);
  let state = await reveal(h,guest,30);
  assert.equal(state.round.lives,0);
  assert.equal(state.round.success,false);
  assert.equal(state.round.revealed.length,2);

  await ok(host,'backSettings');
  await ok(host,'settings',{settings:{cardsPerPlayer:2}});
  await ok(host,'start');
  fixNumbers(h,[50,40,30,60]);
  await reveal(h,host,50);
  state = await reveal(h,guest,30);
  assert.equal(state.round.success,false);
  assert.deepEqual(cardGroups(state.round,null).left.map(card=>card.number),[40,60]);

  await ok(host,'backSettings');
  await ok(host,'settings',{settings:{mode:'topic',lifeMode:'endless',cardsPerPlayer:1,answerSeconds:1,setter:host.name}});
  await ok(host,'start');
  state = await ok(host,'wavelengthTopic',{source:'random'});
  state = await at(h,host,state.round.clock.endsAt + 800);
  assert.equal(state.round.phase,'result');
  assert.equal(state.round.success,false);
  assert.equal(state.round.lives,-1);
  assert.ok(state.round.cards.every(card=>card.status === 'unanswered'));
  assert.equal((await host.history()).record.length,3);
});

test('setter takes over on departure and the departed seat cannot reacquire cards',async t=>{
  const {h,host,guest,watch,players} = await setup({cardsPerPlayer:2,lives:10,answerSeconds:1,
    revealSeconds:null,setter:'Player1'},{count:3});
  t.after(()=>h.sqlite.close());
  const third = players[2];
  let state = await ok(host,'start');
  assert.equal((await guest.state()).round.setter,guest.name);
  await guest.send('leave');
  state = await third.state();
  assert.equal(state.round.setter,third.name);
  assert.equal(state.round.lives,8);
  assert.ok(state.round.candidate);
  const returned = await h.join(guest.name);
  assert.equal((await returned.state()).round.participant,false);
  state = await ok(third,'wavelengthTopic',{source:'random'});
  assert.equal(state.round.total,6);
  ({round:state} = await at(h,host,state.round.clock.startsAt));
  const original = state.cards;
  h.advance(30);
  const recovered = await h.join(host.name);
  assert.deepEqual((await recovered.state()).round.cards,original);
  assert.equal((await host.get()).status,401);
  state = await ok(recovered,'wavelengthAnswer',{turn:state.clock.turn,answers:Object.fromEntries(original.map(card=>[card.id,'復帰']))});
  state = await at(h,recovered,state.round.clock.endsAt + 800);
  assert.equal(state.round.lives,6);
  const beforeLeave = state.round.cards.filter(card=>card.owner === third.name);
  assert.ok(beforeLeave.every(card=>card.status === 'unanswered'));
  await third.send('leave');
  state = await recovered.state();
  assert.equal(state.round.lives,6);
  assert.equal((await watch.state()).round.cards.find(card=>card.owner === guest.name).status,'departed');
  assert.equal((await watch.state()).round.cards.find(card=>card.owner === guest.name).number,undefined);
});
