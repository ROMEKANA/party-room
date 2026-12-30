import {resolveAvatarId} from '../shared/core/player-profile.js';
import {gameMembers, isOnline, leave, members, notifyRoster, playing, promoteEntrants, reconcilePlayerSettings, requireGame, setHost} from './room.js';
import {shuffle} from './core/shuffle.js';
import {GAMES} from '../web/games.js';
import {ROOM_DEFAULTS,ROOM_SETTINGS} from '../shared/core/room-settings.js';
import {validSetting} from '../shared/core/settings.js';


export function currentStartProblem(s,now,games) {
  if (!s.game || playing(s,games)) return '';
  const players = gameMembers(s);
  const registered = games?.get(s.game);
  const game = registered?.meta ?? GAMES[s.game];
  const constraints = registered?.startConstraints?.(s,players);
  const max = constraints?.max ?? game.max;
  const excess = players.length - max;
  const limit = constraints?.limitLabel ?? (game.min === max ? `このゲームは${max}人専用です。` :
    `プレイヤーは${max}人までです。`);
  const belowMinimum = players.length < game.min ? '開始にはプレイヤーが'+game.min+'人以上必要です。' : '';
  const countProblem = excess > 0 ? limit+excess+'人を観戦者にしてください。' : constraints?.problem ?? belowMinimum;
  return [countProblem,players.some(p => !isOnline(p,now)) ? '切断中のプレイヤーがいます。' : ''].filter(Boolean).join(' ');
}

function changeScreen(s,game,games) {
  for (const entry of games?.values() ?? []) {
    if (entry.clearSeatRecovery) s.players.forEach(entry.clearSeatRecovery);
  }
  games?.get(s.game)?.onScreenChange?.(s,game);
  s.game = game;
  s.scope = crypto.randomUUID();
  s.round = null;
  s.players = members(s);
  promoteEntrants(s,games);
  reconcilePlayerSettings(s,{},games);
  games?.get(game)?.onScreenEnter?.(s,()=>notifyRoster(s,{orderChanged:true},games));
}

export function checkScope(s,a) {
  requireGame(a.scope === s.scope && a.game === s.game,
    '画面が切り替わりました。最新の画面で操作してください。',409,'stale');
}

export function action(s, p, a, now,games) {
  const r = s.round;
  const host = s.host === p.id;
  const registration = games?.get(s.game);
  checkScope(s,a);
  if (a.type === 'leave') return leave(s,p,now,games);
  if (['transfer','kick','participation','swapPlayers'].includes(a.type)) {
    const target = members(s).find(person => person.id === a.player);
    requireGame(host,'プレイヤーを管理できるのはホストです。',403,'forbidden');
    requireGame(target,'この参加者は現在ルームにいません。');
    if (a.type === 'transfer') {
      requireGame(target !== p && isOnline(target,now),'接続中の他の参加者にホストを譲渡してください。');
      setHost(s,target.id);
    } else if (a.type === 'kick') {
      requireGame(target !== p,'自分をキックすることはできません。');
      leave(s,target,now,games);
    } else if (a.type === 'participation') {
      requireGame(typeof a.spectating === 'boolean','参加区分が無効です。',400);
      requireGame(!playing(s,games) || !r.ids.includes(target.id),'対戦中のプレイヤーの参加区分は変更できません。');
      target.participation = a.spectating ? 'spectator' : playing(s,games) ? 'entrant' : 'player';
      reconcilePlayerSettings(s,{adjustParent:true},games);
    } else {
      requireGame(!playing(s,games),'対戦中はプレイヤー順を変更できません。');
      const other = members(s).find(person => person.id === a.other);
      requireGame(other && other !== target,'入れ替える2人を選んでください。');
      const first = s.players.indexOf(target), second = s.players.indexOf(other);
      [s.players[first],s.players[second]] = [s.players[second],s.players[first]];
      reconcilePlayerSettings(s,{orderChanged:true,adjustParent:true},games);
    }
    return;
  }
  if (a.type === 'commonSettings') {
    requireGame(host,'共通設定を変更できるのはホストです。');
    const fields = ROOM_SETTINGS.filter(field=>Object.hasOwn(a,field.wireKey ?? field.key));
    requireGame(fields.length > 0,'共通設定が指定されていません。',400);
    const patch = {};
    for (const field of fields) {
      requireGame(field.duringPlay || !playing(s,games),'対戦中は通信猶予を変更できません。');
      const value = a[field.wireKey ?? field.key];
      requireGame(validSetting(field,value,{}),field.error ?? '通信猶予が範囲外です。',400);
      patch[field.key] = value;
    }
    Object.assign(s.common,patch);
    return;
  }
  if (a.type === 'shuffle') {
    requireGame(host && !playing(s,games),'プレイヤー順を変更できるのは試合中以外のホストです。');
    const previous = s.players;
    s.players = registration?.shufflePlayers?.(s,shuffle) ?? shuffle(s.players);
    reconcilePlayerSettings(s,{orderChanged:previous.some((entry,index)=>entry !== s.players[index])},games);
    return;
  }
  if (a.type === 'browse' || a.type === 'choose') {
    requireGame(host && !s.game && !r,'ゲームを選択できるのはロビーのホストです。');
    requireGame(games?.has(a.choice) || Object.hasOwn(GAMES,a.choice),'ゲームが見つかりません。',400);
    if (a.type === 'browse') s.selectedGame = a.choice;
    else {
      requireGame(a.choice === s.selectedGame,'選択中のゲームが変わりました。');
      changeScreen(s,a.choice,games);
    }
    return;
  }
  const operations = registration?.operations;
  const operation = operations && typeof a.type === 'string' && Object.hasOwn(operations,a.type) ? operations[a.type] : null;
  if (operation?.concurrency === 'game') return operation.handle(s,p.id,a,now,host);
  if (operation?.concurrency === 'turn') {
    requireGame(r && r.id === a.round,'対戦が切り替わりました。',409,operation.closedCode);
    operation.check?.(r,a,now);
    if (operation.checkAuthority !== false) requireGame(r.ids.includes(p.id),operation.forbidden ?? '観戦中はこの操作ができません。',403,'forbidden');
    return operation.handle(r,p.id,a,now,s);
  }
  requireGame((r?.id ?? null) === a.round && (r?.version ?? 0) === a.version,
    'ゲームが進みました。最新の画面で操作してください。',409,'stale');
  if (operation?.concurrency === 'setup') return operation.handle(s,p.id,a,now,host);
  if (operation) {
    requireGame(r && r.ids.includes(p.id),operation.forbidden ?? '観戦中はこの操作ができません。',403,'forbidden');
    return operation.handle(r,p.id,a,now,s);
  }
  if (a.type === 'lobby' || a.type === 'backSettings' || a.type === 'end') {
    requireGame(host && s.game && (a.type === 'lobby' || r) &&
      (a.type !== 'backSettings' || !playing(s,games)), '画面を移動できるのはホストです。');
    changeScreen(s,a.type === 'lobby' ? null : s.game,games);
  } else if (a.type === 'resetGameSettings' || a.type === 'resetCommonSettings') {
    requireGame(host,'設定を初期化できるのはホストです。',403,'forbidden');
    requireGame(a.hostEpoch === (s.hostEpoch ?? null),'ホストが交代しました。設定を開き直してください。',409,'stale');
    requireGame(!playing(s,games),'対戦中は設定を初期化できません。');
    if (a.type === 'resetCommonSettings') {
      s.common = {...ROOM_DEFAULTS};
      return;
    }
    requireGame(registration,'ゲームが見つかりません。',400);
    const settings = registration.settings;
    if (settings) {
      // Resolve missing saved values with the current room context and the game's own defaults.
      s[settings.storageKey] = settings.read({...s,[settings.storageKey]:undefined});
      settings.onReset?.(s);
      registration.onSettingsChanged?.(s,()=>notifyRoster(s,{orderChanged:true},games));
    }
  } else if (a.type === 'settings') {
    const settings = registration?.settings;
    requireGame(host && settings && !playing(s,games),'設定変更は開始前か結果画面のホストのみです。');
    s[settings.storageKey] = settings.apply(s,a.settings);
    registration.onSettingsChanged?.(s,()=>notifyRoster(s,{orderChanged:true},games));
  } else if (a.type === 'start') {
    requireGame(host && s.game && !playing(s,games), '開始できるのは待機中か結果画面のホストです。');
    const issue = currentStartProblem(s,now,games);
    requireGame(!issue,issue);
    let players = gameMembers(s);
    const ids = players.map(p => p.id);
    s.players = members(s);
    requireGame(registration,'ゲームが見つかりません。',400);
    const prior = s.players;
    const started = registration.start(s,ids,now,players);
    if (started?.roundAfterStart) players = started.players;
    else s.round = started;
    if (s.players !== prior) notifyRoster(s,{orderChanged:true},games);
    if (registration.resultParticipants) s.round.resultSeatReplacements = [];
    s.round.colors = players.map(p => p.color);
    s.round.avatarIds = players.map(p => resolveAvatarId(p.avatarId,p.color));
    s.scope = s.round.id;
  } else if (registration?.dispatch) {
    return registration.dispatch(s,p,a,now,host);
  } else requireGame(false,'不明な操作です。',400);
}
