import {DEFAULTS,hasParent,rightNeighbor} from '../web/config.js';
import {BATTLE,JOB_BATTLE,CIRCLE,DEFAULT_HISTORY_MINUTES,HISTORY_MINUTES,GAMES,HINT_GAME,TIER,WEREWOLF} from '../web/games.js';
import {BATTLE_CHOICES,BATTLE_DEFAULTS} from '../web/battle-rules.js';
import {JOB_BATTLE_FIXED} from '../web/battle-jobs.js';
import {randomTopic} from './topics.js';
import {PLAYER_NAME_ERROR,isAvatarId,normalizePlayerName,resolveAvatarId,validPlayerName} from '../web/player-profile.js';
import {TURN_GRACE_CHOICES,TURN_GRACE_DEFAULTS} from '../web/time-settings.js';
import {WAR_CHOICES,WAR_DEFAULTS} from '../web/black-white-war-rules.js';
import {NUMBER_CHOICES,NUMBER_DEFAULTS} from '../web/number-clash-rules.js';
import {FOUR_CHOICES,FOUR_DEFAULTS} from '../web/four-rules.js';
import {ADVANCED_MEMORY_DEFAULTS,MEMORY_CHOICES,MEMORY_DEFAULTS} from '../web/memory-battle-rules.js';
import {hintSettingsFor} from '../web/hint-rules.js';
import {restoreSettings,settingChoice} from './settings.js';

const COMMON_DEFAULTS = {historyMinutes:DEFAULT_HISTORY_MINUTES,...TURN_GRACE_DEFAULTS};
export const ONLINE_MS = 15_000;
export const HOST_GRACE_MS = 30_000;
export const HEARTBEAT_MS = 6_000;
const ROOM_MAX = 10;
export const initialRoom = () => ({
  settings:{...DEFAULTS}, players:[], host:null, round:null,
  game:null, selectedGame:TIER, scope:null, common:{...COMMON_DEFAULTS},
  rotation:{parent:null, setter:null}, previousParent:null,
});
const COMMON_CHOICES = {historyMinutes:HISTORY_MINUTES,...TURN_GRACE_CHOICES};
const GAME_SETTINGS = {
  battleSettings:[BATTLE_DEFAULTS,BATTLE_CHOICES],
  jobBattleSettings:[BATTLE_DEFAULTS,BATTLE_CHOICES],
  numberSettings:[NUMBER_DEFAULTS,NUMBER_CHOICES],
  warSettings:[WAR_DEFAULTS,WAR_CHOICES],
  fourSettings:[FOUR_DEFAULTS,FOUR_CHOICES],
  memorySettings:[MEMORY_DEFAULTS,MEMORY_CHOICES],
  advancedMemorySettings:[ADVANCED_MEMORY_DEFAULTS,MEMORY_CHOICES],
};

export function prepareRoom(s) {
  s.players ??= [];
  s.rotation ??= {parent:null,setter:null};
  s.common = restoreSettings(s.common,COMMON_DEFAULTS,(key,value)=>settingChoice(COMMON_CHOICES,key,value));
  if (!Object.hasOwn(GAMES,s.selectedGame)) s.selectedGame = TIER;
  if (s.game !== null && (!Object.hasOwn(GAMES,s.game) || typeof s.scope !== 'string' ||
      s.round && (s.round.id !== s.scope || !Array.isArray(s.round.ids)))) {
    // Persisted settings and sessions can still be used from the lobby.
    s.game = s.round = null;
    s.scope = crypto.randomUUID();
  }
  for (const player of s.players) {
    if (!['player','entrant','spectator'].includes(player.participation)) {
      player.participation = playing(s) && !s.round.ids.includes(player.id) ? 'entrant' : 'player';
    }
  }
  promoteEntrants(s);
  const ids = playerIds(s);
  s.settings = restoreSettings(s.settings,DEFAULTS,tierSettingValidator(ids));
  for (const [key,[defaults,choices]] of Object.entries(GAME_SETTINGS)) {
    if (!Object.hasOwn(s,key)) continue;
    const playerKey = key === 'fourSettings' ? 'starter' : Object.hasOwn(defaults,'bossId') ? 'bossId' : null;
    s[key] = restoreSettings(s[key],defaults,(name,value)=>settingChoice(choices,name,value) ||
      name === playerKey && ids.includes(value));
  }
  if (s.hintSettings) s.hintSettings = hintSettingsFor(s.hintSettings,ids);
  if (s.game !== HINT_GAME) delete s.hintSession;
  delete s.legacyRound;
}
function resetEmpty(s) {
  const settings = {...s.settings,nominatedParent:null,nominatedMode1Setter:null,nominatedSetter:null};
  Object.assign(s,initialRoom(),{settings,common:s.common,nominees:{}});
  delete s.hintSession;
  if (s.hintSettings) s.hintSettings = hintSettingsFor(s.hintSettings,[]);
  if (s.battleSettings) s.battleSettings.bossId = null;
  delete s.battleTeams;
  delete s.jobBattleTeams;
  if (s.fourSettings) delete s.fourSettings.starter;
}
export class GameError extends Error {
  constructor(message, status = 409, code = 'invalid') {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export function requireGame(ok, message, status, code) {
  if (!ok) throw new GameError(message, status, code);
}
export const isOnline = (p, now) => Boolean(p && !p.left && p.seen + ONLINE_MS > now);
export const connected = (s, now) => s.players.filter(p => isOnline(p, now));
function validNominees(ids, {setter, parent, nonParentSetter}) {
  setter = ids.includes(setter) ? setter : null;
  return {
    setter,
    parent: setter === null ? null : ids.includes(parent) && parent !== setter
      ? parent : rightNeighbor(ids,setter),
    nonParentSetter: ids.includes(nonParentSetter) ? nonParentSetter : null,
  };
}
export const members = s => s.players.filter(p => !p.left);
export const gameMembers = s => members(s).filter(p => p.participation !== 'spectator' && p.participation !== 'entrant');
const playerIds = s => gameMembers(s).map(p => p.id);
export function departedPlayers(s) {
  const present = new Set(members(s).map(p => p.id));
  return new Set(s.round.ids.filter(id=>!present.has(id)));
}
export const playing = s => Boolean(s.round && s.round.phase !== (s.game === CIRCLE ? 'finished' : 'result'));

export function promoteEntrants(s) {
  if (playing(s)) return;
  for (const player of members(s)) {
    if (player.participation === 'entrant') player.participation = 'player';
  }
}

export function balanceTeams(ids, previous = {}) {
  const pink = (previous.pink ?? []).filter(id => ids.includes(id)).slice(0,Math.ceil(ids.length/2));
  const blue = (previous.blue ?? []).filter(id => ids.includes(id)).slice(0,Math.floor(ids.length/2));
  for (const id of ids) {
    if (!pink.includes(id) && !blue.includes(id)) {
      (pink.length < Math.ceil(ids.length/2) ? pink : blue).push(id);
    }
  }
  return {pink,blue};
}

export function battleStorage(game) {
  return game === JOB_BATTLE ? {settings:'jobBattleSettings',teams:'jobBattleTeams'} :
    {settings:'battleSettings',teams:'battleTeams'};
}

export function battleRoster(s, game = s.game) {
  const players = gameMembers(s);
  const keys = battleStorage(game);
  const settings = {...BATTLE_DEFAULTS,...s[keys.settings]};
  if (game === JOB_BATTLE) {
    Object.assign(settings,JOB_BATTLE_FIXED,{bossId:null});
    if (settings.mode === 'boss') settings.mode = BATTLE_DEFAULTS.mode;
  }
  if (!players.some(player => player.id === settings.bossId)) settings.bossId = null;
  return {settings,teams:balanceTeams(players.map(player => player.id),s[keys.teams])};
}

function reconcileBattleRoster(s) {
  for (const game of [BATTLE,JOB_BATTLE]) {
    const keys = battleStorage(game);
    if (!s[keys.settings] && !s[keys.teams]) continue;
    const {settings,teams} = battleRoster(s,game);
    if (s[keys.settings]) s[keys.settings] = settings;
    if (s[keys.teams]) s[keys.teams] = teams;
  }
}

export function roundRoster(round) {
  return round.ids.map((id,index) => {
    const color = round.colors?.[index];
    return {id,color,avatarId:resolveAvatarId(round.avatarIds?.[index],color)};
  });
}

export function roundPlayers(s, now) {
  const active = playing(s);
  return roundRoster(s.round).map(({id,color,avatarId}) => {
    const player = s.players.find(p => p.id === id);
    return {id,color,avatarId:active ? resolveAvatarId(player?.avatarId ?? avatarId,color) : avatarId,online:isOnline(player,now)};
  });
}
const currentNominees = settings => ({
  parent:settings.nominatedParent, setter:settings.nominatedSetter,
  nonParentSetter:settings.nominatedMode1Setter,
});
function setNominees(settings, {parent,setter,nonParentSetter}) {
  settings.nominatedParent = parent;
  settings.nominatedSetter = setter;
  settings.nominatedMode1Setter = nonParentSetter;
}

export function moveRolesFirst(players, setter, parent) {
  return [players.find(p => p.id === setter), players.find(p => p.id === parent),
    ...players.filter(p => p.id !== setter && p.id !== parent)];
}

export function alignRoles(s) {
  const {mode,nominatedSetter:setter,nominatedParent:parent} = s.settings;
  if (s.game === TIER && hasParent(mode) && setter !== null && parent !== null &&
      parent !== rightNeighbor(playerIds(s),setter)) {
    s.players = moveRolesFirst(s.players,setter,parent);
    if (s.fourSettings) delete s.fourSettings.starter;
  }
}

function reconcileNominees(s) {
  const ids = playerIds(s);
  setNominees(s.settings,validNominees(ids,currentNominees(s.settings)));
  for (const [mode,entry] of Object.entries(s.nominees ?? {})) {
    s.nominees[mode] = validNominees(ids,entry ?? {});
  }
}

export function reconcilePlayerSettings(s, {orderChanged = false, adjustParent = false} = {}) {
  reconcileNominees(s);
  reconcileBattleRoster(s);
  if (s.hintSettings) s.hintSettings = hintSettingsFor(s.hintSettings,playerIds(s));
  if (adjustParent) {
    const ids = playerIds(s);
    const settings = s.settings;
    if (hasParent(settings.mode)) settings.nominatedParent = rightNeighbor(ids,settings.nominatedSetter);
    for (const [mode,nominees] of Object.entries(s.nominees ?? {})) {
      if (hasParent(Number(mode))) nominees.parent = rightNeighbor(ids,nominees.setter);
    }
  }
  if (s.fourSettings && (orderChanged || !playerIds(s).includes(s.fourSettings.starter))) {
    delete s.fourSettings.starter;
  }
}

export const isExpired = (p,now) => p.seen + ONLINE_MS + HOST_GRACE_MS <= now;
function removeMember(s,p) {
  if (s.round?.mode === 4 && playing(s) && s.round.ids.includes(p.id) &&
      !s.round.drafts?.[s.round.ids.indexOf(p.id)]?.final) {
    s.round = null;
    s.scope = crypto.randomUUID();
    s.players = members(s);
  }
  if (s.fourSettings) delete s.fourSettings.starter;
  if (s.game === HINT_GAME && playing(s) && s.round.ids.includes(p.id) && !s.round.departed.includes(p.id)) {
    s.round.departed.push(p.id);
    s.round.version++;
    delete p.wolfRecovery;
  }
  p.left = true;
  if (s.game !== WEREWOLF || !p.wolfRecovery) p.token = null;
  // Keep a departed match participant available for same-name recovery and the final roster.
  if (!s.round?.ids.includes(p.id)) s.players = s.players.filter(person => person !== p);
}

export function reconcile(s, now) {
  for (const p of members(s)) {
    if (isExpired(p,now)) removeMember(s,p);
  }
  promoteEntrants(s);
  if (!members(s).length) {
    if (s.players.length || s.game || s.scope || s.round || s.host || s.selectedGame !== TIER) resetEmpty(s);
    return;
  }
  if (!members(s).some(p => p.id === s.host)) s.host = connected(s,now)[0]?.id ?? null;
  if (s.game === TIER && s.round?.phase === 'topic' && !s.round.candidate) s.round.candidate = randomTopic();
  reconcilePlayerSettings(s);
}

export function join(s, name, now, token, avatarId) {
  const id = normalizePlayerName(name);
  let p = s.players.find(person => person.id === id);
  const existing = Boolean(p && (!p.left || (playing(s) && s.round.ids.includes(id))));
  requireGame(validPlayerName(id,existing),PLAYER_NAME_ERROR,400);
  requireGame(avatarId === undefined || isAvatarId(avatarId),'プレイヤーアイコンを選び直してください。',400);
  if (p?.token && token === p.token && s.round?.mode === 4 && playing(s) && s.round.ids.includes(id)) {
    p.seen = Math.max(p.seen,now);
    return p;
  }
  const protectedSeat = (s.game === WEREWOLF || s.game === HINT_GAME && playing(s)) && s.round?.ids.includes(id) && p?.wolfRecovery;
  requireGame(!protectedSeat || token===p.wolfRecovery || Boolean(p.token && token===p.token),
    (s.game === WEREWOLF ? 'この名前は人狼ゲームに参加中です。' : 'この名前は対戦に参加中です。')+
      '元のブラウザーから再接続してください。',403,'protectedSeat');
  const present = members(s);
  if (!p || p.left) {
    requireGame(present.length < ROOM_MAX, '満員です。同じ名前での復帰は可能です。', 409, 'full');
    if (s.fourSettings) delete s.fourSettings.starter;
    const used = new Set(present.map(person => person.color));
    const free = Array.from({length:ROOM_MAX}, (_,i) => i).filter(color => !used.has(color));
    const historical = new Set(s.players.map(person => person.color));
    const color = p && free.includes(p.color) ? p.color : free.find(value => !historical.has(value)) ?? free[0];
    if (!p || (!playing(s) && !protectedSeat)) {
      s.players = s.players.filter(person => person !== p);
      p = {id,color,participation:playing(s) ? 'entrant' : 'player'};
      s.players.push(p);
    } else {
      p.color = color;
      p.participation = playing(s) && (!s.round.ids.includes(id) || s.game === HINT_GAME && s.round.departed.includes(id)) ? 'entrant' : 'player';
    }
  }
  p.avatarId = resolveAvatarId(avatarId ?? p.avatarId,p.color);
  p.token = crypto.randomUUID();
  p.seen = Math.max(p.seen ?? now,now);
  p.left = false;
  p.last = [];
  s.host ??= id;
  reconcilePlayerSettings(s);
  return p;
}

export function leave(s, p, now) {
  removeMember(s,p);
  reconcile(s,now);
}
function tierSettingValidator(ids) {
  const nominees = [null,...ids];
  const choices = {
    mode:[1,2,3,4], difficulty:['easy','normal','hard'], randomMode:['random','balanced','centerWeighted'],
    peekBoardWhileTyping:[true,false], edgePrerequisites:[true,false], mode1Wrong:['reveal','retry'], mode1Scoring:[true,false], mode1ConfirmTurn:[true,false], mode2Rule:['perfect','accuracy'],
    mode2ShowAuthors:[true,false], mode3ShowAuthors:[true,false], mode4ShowAuthors:[true,false],
    mode2Target:Array.from({length:10}, (_,i) => (i+1)*10),
    nominatedParent:nominees, nominatedMode1Setter:nominees, nominatedSetter:nominees,
  };
  const max = {cardsPerPlayer:10,mode1Lives:30,mode2Attempts:10};
  return (key,value) => settingChoice(choices,key,value) ||
    Object.hasOwn(max,key) && Number.isInteger(value) && value >= 1 && value <= max[key];
}

export function settingsFor(s, patch) {
  requireGame(patch && typeof patch === 'object' && !Array.isArray(patch), '設定が無効です。', 400);
  const next = {...s.settings};
  const ids = playerIds(s);
  const valid = tierSettingValidator(ids);
  for (const [key,value] of Object.entries(patch)) {
    requireGame(valid(key,value),'設定値が範囲外です。',400);
    next[key] = value;
  }
  if (next.mode !== s.settings.mode) {
    s.nominees ??= {};
    s.nominees[s.settings.mode] = currentNominees(s.settings);
    setNominees(next,validNominees(ids,s.nominees[next.mode] ?? {}));
    for (const key of ['nominatedMode1Setter','nominatedSetter','nominatedParent']) {
      if (Object.hasOwn(patch,key)) next[key] = patch[key];
    }
  }
  if (patch.nominatedSetter != null) {
    requireGame(hasParent(next.mode),'このモードに親はありません。');
  }
  if (patch.nominatedParent != null) {
    requireGame(hasParent(next.mode) && next.nominatedSetter && next.nominatedSetter !== patch.nominatedParent,
      'お題担当を指名してから、お題担当以外の人を親に選んでください。');
  }
  if (Object.hasOwn(patch,'nominatedSetter') && !Object.hasOwn(patch,'nominatedParent')) {
    next.nominatedParent = rightNeighbor(ids,next.nominatedSetter);
  }
  setNominees(next,validNominees(ids,currentNominees(next)));
  return next;
}
