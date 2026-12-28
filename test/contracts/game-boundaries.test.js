import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';

const composition = new Set([
  'server/entry.js','web/core/game-registration.js','web/games.js','web/release-data.js',
]);
const legacyGameFiles = new Set([
  'server/battle.js','server/black-white-war.js','server/circle.js','server/consensus.js',
  'server/four.js','server/hint-game.js','server/hint-topics.js','server/memory-battle-effects.js',
  'server/memory-battle.js','server/mode1.js','server/mode23.js','server/placement.js','server/round.js',
  'server/tier-history.js','server/topics.js','server/werewolf.js',
  'web/battle.js','web/battle-jobs.js','web/battle-rules.js','web/black-white-war.js','web/black-white-war-rules.js',
  'web/circle.js','web/consensus.js','web/four.js','web/four-rules.js','web/hint-game.js','web/hint-rules.js',
  'web/memory-battle.js','web/memory-battle-rules.js','web/tier-history.js','web/werewolf.js',
  'web/werewolf-guide.js','web/werewolf-rules.js','web/number-clash.js','web/number-clash-rules.js',
]);
const names = /\b(?:TIER|CIRCLE|BATTLE|JOB_BATTLE|FOUR|BLACK_WHITE_WAR|WEREWOLF|HINT_GAME|MEMORY_BATTLE|ADVANCED_MEMORY_BATTLE|isBattle|isMemoryBattle|battleMove|battleJob|battleSwap|battleRandom|fourColumn|memoryCard|warCard|wolfRecovery|hintSession|hintSubmit|hintAnswer|resetWolfHistory|resetWolfPoints|battleSettings|jobBattleSettings|memorySettings|advancedMemorySettings|hintSettings|wolfSettings|fourSettings|warSettings|consensusResult|nominatedParent|nominatedSetter|nominatedMode1Setter|wolfNight|wolfInProgress|hintGame|fourGame|battleGame|warGame|memoryGame|wolfGame|circleLog|hintTopic|hintPass|battleJobDetail|wolfEndDiscussion)\b|['"](?:job-battle|unknown-battle|memory-battle|advanced-memory-battle|black-white-war|hint-game|werewolf|circle-cross|simultaneous-four|attemptResult|turnResult|voteResult|discussion|jobs|oral)['"]/;
const conditions = /\b(?:if|switch|case)\b|[?]|&&|\|\||=>|^[\s]*(?:\{|[A-Za-z]+:)/;
const newGame = /unanimous(?:-game|Settings|Session|Submit|Answer|Topic|Judge|Recovery|Reroll)|UNANIMOUS_GAME|number-wavelength|NUMBER_WAVELENGTH|wavelength(?:Settings|Session|Topic|Reroll|Answer|Reveal)/;
const migrated = /\b(?:number(?:Card|Closed|Invalid|Settings|Game|Match|Board|Clash|View|Ranking)|NUMBER_CLASH)\b|number-clash/;

async function modules(directory) {
  const entries = await readdir(directory,{withFileTypes:true});
  const paths = await Promise.all(entries.map(entry=>{
    const path = directory+'/'+entry.name;
    return entry.isDirectory() ? modules(path) : entry.name.endsWith('.js') ? [path] : [];
  }));
  return paths.flat();
}

export async function legacyBranches() {
  const inventory = {};
  const paths = (await Promise.all(['web','server','shared'].map(modules))).flat().sort();
  for (const path of paths) {
    if (composition.has(path) || legacyGameFiles.has(path) || /^(server|web|shared)\/games\//.test(path)) continue;
    const source = await readFile(path,'utf8');
    assert.doesNotMatch(source,migrated,path);
    assert.doesNotMatch(source,newGame,path);
    assert.doesNotMatch(source,/^import\b[^\n]+['"][^'"]*(?:\/games\/|\/families\/)/m,path);
    const matches = source.split('\n').map(line=>line.trim())
      .filter(line=>line && !line.startsWith('//') && (names.test(line) && conditions.test(line) ||
        /^import\b.*from ['"][^'"]*\/(?:battle|battle-rules|battle-jobs|circle|consensus|four|four-rules|hint-game|hint-rules|black-white-war|black-white-war-rules|memory-battle|memory-battle-rules|werewolf|werewolf-rules|werewolf-guide|tier-history|topics|mode1|mode23|round|placement)\.js/.test(line)));
    if (matches.length) inventory[path] = matches;
  }
  return inventory;
}

test('common files do not gain game-specific branches or imports and exclude the migrated game',async()=>{
  assert.deepEqual(await legacyBranches(),{});
});
