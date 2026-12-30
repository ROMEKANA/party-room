import {GAMES,DEFAULT_GAME_ID} from '../web/games.js';
import {PLAYER_NAME_ERROR,isAvatarId,normalizePlayerName,resolveAvatarId,validPlayerName} from '../shared/core/player-profile.js';
import {ROOM_DEFAULTS,ROOM_SETTINGS} from '../shared/core/room-settings.js';
import {restoreDeclaredSettings} from '../shared/core/settings.js';

export const ONLINE_MS = 15_000;
export const HOST_GRACE_MS = 30_000;
export const HEARTBEAT_MS = 6_000;
const ROOM_MAX = 10;
export function initialRoom(games) {
  const s = {players:[],host:null,hostEpoch:null,round:null,game:null,selectedGame:DEFAULT_GAME_ID,scope:null,common:{...ROOM_DEFAULTS}};
  for (const game of games?.values() ?? []) game.initialize?.(s);
  return s;
}
export function prepareRoom(s,games) {
  s.players ??= [];
  s.common = restoreDeclaredSettings(ROOM_SETTINGS,s.common);
  if (!games?.has(s.selectedGame) && !Object.hasOwn(GAMES,s.selectedGame)) s.selectedGame = DEFAULT_GAME_ID;
  if (s.game !== null && (!games?.has(s.game) && !Object.hasOwn(GAMES,s.game) || typeof s.scope !== 'string' ||
      s.round && (s.round.id !== s.scope || !Array.isArray(s.round.ids)))) {
    // Persisted settings and sessions can still be used from the lobby.
    s.game = s.round = null;
    s.scope = crypto.randomUUID();
  }
  for (const player of s.players) {
    if (!['player','entrant','spectator'].includes(player.participation)) {
      player.participation = playing(s,games) && !s.round.ids.includes(player.id) ? 'entrant' : 'player';
    }
  }
  promoteEntrants(s,games);
  for (const game of games?.values() ?? []) {
    const settings = game.settings;
    if (settings && settings.restore !== false && (settings.always || Object.hasOwn(s,settings.storageKey))) s[settings.storageKey] = settings.read(s);
    game.prepareRoom?.(s);
  }
  if (games?.get(s.game)?.resultParticipants && playing(s,games) && !Array.isArray(s.round.resultSeatReplacements)) {
    s.round.resultSeatReplacements = [];
  }
  delete s.legacyRound;
}
function resetEmpty(s,games) {
  const previous = {...s};
  Object.assign(s,initialRoom(games),{common:s.common});
  for (const game of games?.values() ?? []) game.onEmpty?.(s,previous);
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
export const members = s => s.players.filter(p => !p.left);
export const gameMembers = s => members(s).filter(p => p.participation !== 'spectator' && p.participation !== 'entrant');
export function departedPlayers(s) {
  const present = new Set(members(s).map(p => p.id));
  return new Set(s.round.ids.filter(id=>!present.has(id)));
}
export function playing(s,games) {
  if (!s.round) return false;
  const game = games?.get(s.game);
  return game ? !game.isFinished(s.round) : s.round.phase !== 'result';
}

export function promoteEntrants(s,games) {
  if (playing(s,games)) return;
  for (const player of members(s)) {
    if (player.participation === 'entrant') player.participation = 'player';
  }
}

export function roundRoster(round) {
  return round.ids.map((id,index) => {
    const color = round.colors?.[index];
    return {id,color,avatarId:resolveAvatarId(round.avatarIds?.[index],color)};
  });
}

export function roundPlayers(s, now,games) {
  const active = playing(s,games);
  return roundRoster(s.round).map(({id,color,avatarId}) => {
    const player = s.players.find(p => p.id === id);
    return {id,color,avatarId:active ? resolveAvatarId(player?.avatarId ?? avatarId,color) : avatarId,online:isOnline(player,now)};
  });
}
export function moveRolesFirst(players, setter, parent) {
  return [players.find(p => p.id === setter), players.find(p => p.id === parent),
    ...players.filter(p => p.id !== setter && p.id !== parent)];
}

export function notifyRoster(s,options,games) {
  for (const game of games?.values() ?? []) game.onRosterChanged?.(s,options);
}

export function reconcilePlayerSettings(s,options = {},games) {
  notifyRoster(s,options,games);
}

export const isExpired = (p,now) => p.seen + ONLINE_MS + HOST_GRACE_MS <= now;
function removeMember(s,p,games) {
  games?.get(s.game)?.onLeave?.(s,p,playing(s,games));
  notifyRoster(s,{membershipChanged:true},games);
  p.left = true;
  if (!games?.get(s.game)?.keepDepartedToken?.(p)) p.token = null;
  // Keep a departed match participant available for same-name recovery and the final roster.
  if (!s.round?.ids.includes(p.id)) s.players = s.players.filter(person => person !== p);
}

export function setHost(s,id) {
  if (s.host === id) return;
  s.host = id;
  s.hostEpoch = crypto.randomUUID();
}

export function reconcile(s, now,games) {
  for (const p of members(s)) {
    if (isExpired(p,now)) removeMember(s,p,games);
  }
  promoteEntrants(s,games);
  if (!members(s).length) {
    if (s.players.length || s.game || s.scope || s.round || s.host || s.selectedGame !== DEFAULT_GAME_ID) resetEmpty(s,games);
    return;
  }
  if (!members(s).some(p => p.id === s.host)) setHost(s,connected(s,now)[0]?.id ?? null);
  games?.get(s.game)?.onReconcile?.(s,now);
  reconcilePlayerSettings(s,{},games);
}

export function join(s, name, now, token, avatarId,games) {
  const id = normalizePlayerName(name);
  let p = s.players.find(person => person.id === id);
  const existing = Boolean(p && (!p.left || (playing(s,games) && s.round.ids.includes(id))));
  requireGame(validPlayerName(id,existing),PLAYER_NAME_ERROR,400);
  requireGame(avatarId === undefined || isAvatarId(avatarId),'プレイヤーアイコンを選び直してください。',400);
  const game = games?.get(s.game);
  const active = playing(s,games);
  if (p?.token && token === p.token && game?.reuseSession?.(s,p,active)) {
    p.seen = Math.max(p.seen,now);
    return p;
  }
  const protectedSeat = game?.protectedSeat?.(s,p,active);
  requireGame(!protectedSeat || token === protectedSeat || Boolean(p.token && token === p.token),
    (game?.protectedSeatMessage ?? 'この名前は対戦に参加中です。')+
      '元のブラウザーから再接続してください。',403,'protectedSeat');
  const present = members(s);
  if (!p || p.left) {
    requireGame(present.length < ROOM_MAX, '満員です。同じ名前での復帰は可能です。', 409, 'full');
    notifyRoster(s,{membershipChanged:true},games);
    const used = new Set(present.map(person => person.color));
    const free = Array.from({length:ROOM_MAX}, (_,i) => i).filter(color => !used.has(color));
    const historical = new Set(s.players.map(person => person.color));
    const color = p && free.includes(p.color) ? p.color : free.find(value => !historical.has(value)) ?? free[0];
    if (!p || (!active && !protectedSeat)) {
      const replacements = s.round?.resultSeatReplacements;
      if (Array.isArray(replacements) && s.round.ids.includes(id) && !replacements.includes(id)) replacements.push(id);
      s.players = s.players.filter(person => person !== p);
      p = {id,color,participation:playing(s,games) ? 'entrant' : 'player'};
      s.players.push(p);
    } else {
      p.color = color;
      p.participation = playing(s,games) && (!s.round.ids.includes(id) || game?.returningEntrant?.(s,id)) ? 'entrant' : 'player';
    }
  }
  p.avatarId = resolveAvatarId(avatarId ?? p.avatarId,p.color);
  p.token = crypto.randomUUID();
  p.seen = Math.max(p.seen ?? now,now);
  p.left = false;
  p.last = [];
  if (s.host == null) setHost(s,id);
  reconcilePlayerSettings(s,{},games);
  return p;
}

export function leave(s, p, now,games) {
  removeMember(s,p,games);
  reconcile(s,now,games);
}
