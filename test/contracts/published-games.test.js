import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from '../../scripts/test-support/online.mjs';
import {FOUR,GAME_IDS,GAMES,TIER,UNANIMOUS_GAME,NUMBER_WAVELENGTH,PERSONAL_QUIZ} from '../../web/games.js';

test('all published games restore an active round with separate participant and spectator views',async()=>{
  for (const game of GAME_IDS) {
    const h = harness();
    const roster = [];
    for (let index=0; index<GAMES[game].min; index++) roster.push(await h.join('Player'+index));
    const [host,guest] = roster;
    const observer = await h.join('Observer');
    const action = async (type,fields)=>{
      const reply = await host.send(type,fields);
      assert.equal(reply.status,200,game+' '+type+' '+(reply.error ?? ''));
      return reply.state;
    };
    await action('participation',{player:observer.name,spectating:true});
    await action('browse',{choice:game});
    const setup = await action('choose',{choice:game});
    assert.equal(setup.round,null,game);
    if (game===FOUR) await action('settings',{settings:{starter:host.name}});
    if (game===TIER) await action('settings',{settings:{cardsPerPlayer:5}});
    assert.equal((await guest.send('start')).status,409,game);
    const started = await action('start');
    assert.equal(started.playing,true,game);
    const current = await h.req('state',null,host.token,{'X-App-Version':'11.1.0'});
    assert.equal(current.status,200,game);
    if ([UNANIMOUS_GAME,NUMBER_WAVELENGTH,PERSONAL_QUIZ].includes(game)) assert.equal(current.state.round,null,game);
    else assert.equal(current.state.round.id,started.round.id,game);
    assert.equal((await host.state()).round.id,started.round.id,game);
    const watching = await observer.state();
    assert.equal(watching.round.id,started.round.id,game);
    assert.equal(watching.players.find(player=>player.id===observer.name).spectator,true,game);
    assert.doesNotMatch(JSON.stringify(watching),/"(?:token|wolfRecovery|unanimousRecovery|quizRecovery)":/,game);
    assert.deepEqual((await host.history()).record,[],game);
    assert.equal(h.raw().round.id,started.round.id,game);
    h.sqlite.close();
  }
});
