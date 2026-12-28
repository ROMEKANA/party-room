import assert from 'node:assert/strict';
import {test} from 'node:test';
import {GAME_IDS} from '../web/games.js';
import {historyRegistry} from '../shared/core/history-registry.js';
import {serverGames} from '../server/entry.js';
import {snapshot} from '../server/history.js';

test('all published games register history on the server and client',async()=>{
  globalThis.document = globalThis.window = {addEventListener() {}};
  try {
    const {historyHandlers:client} = await import('../web/history-handlers.js');
    const server = historyRegistry([...serverGames].map(([id,game])=>[id,game.history]));
    for (const registry of [server,client]) {
      assert.deepEqual([...registry.keys()].sort(),[...GAME_IDS].sort());
    }
    for (const handler of client.values()) {
      assert.equal(typeof handler.list,'function');
      assert.equal(typeof handler.detail,'function');
    }
  } finally {
    delete globalThis.document;
    delete globalThis.window;
  }
});

test('history registration rejects duplicates and an unregistered game cannot silently save',()=>{
  const existing = ()=>'existing';
  const extra = ()=>'extra';
  const registry = historyRegistry([['first',existing],['second',extra]]);
  assert.equal(registry.get('second')(),'extra');
  assert.throws(()=>historyRegistry([['first',existing],['first',extra]]),/Duplicate history handler for first/);
  assert.throws(()=>snapshot({game:'unregistered'},0),/Missing history handler for unregistered/);
});
