import {resolveAvatarId} from '../web/player-profile.js';
import {alignRoles, balanceTeams, battleRoster, battleStorage, departedPlayers, gameMembers, isOnline, leave, members, moveRolesFirst, playing, promoteEntrants, reconcilePlayerSettings, requireGame, settingsFor} from './room.js';
import {start, topicAction} from './round.js';
import {mode1} from './mode1.js';
import {consensus} from './consensus.js';
import {mode23} from './mode23.js';
import {act as circleAction,startCircle} from './circle.js';
import {shuffle} from './draw.js';
import {hasParent,startProblem} from '../web/config.js';
import {JOB_BATTLE,isBattle,CIRCLE,FOUR,BLACK_WHITE_WAR,HINT_GAME,NUMBER_CLASH,TIER,WEREWOLF,GAMES,HISTORY_MINUTES,ADVANCED_MEMORY_BATTLE,isMemoryBattle} from '../web/games.js';
import {battleSettings,battleStartProblem,startBattle,submitBattleMove,selectBattleJob} from './battle.js';
import {startWar,submitWarCard,updateWarSettings} from './black-white-war.js';
import {actHint,HINT_OPERATIONS,startHint,updateHintSettings} from './hint-game.js';
import {WAR_DEFAULTS} from '../web/black-white-war-rules.js';
import {numberSettings,startNumberClash,submitNumberCard} from './number-clash.js';
import {NUMBER_DEFAULTS} from '../web/number-clash-rules.js';
import {fourSettings,startFour,submitFour} from './four.js';
import {memorySettingsKey,startMemoryBattle,submitMemoryCard,updateMemorySettings} from './memory-battle.js';
import {FOUR_DEFAULTS} from '../web/four-rules.js';
import {TURN_GRACE_CHOICES} from '../web/time-settings.js';

import {actWerewolf,startWerewolf,updateWolfSettings,wolfSettings,wolfStartProblem,WOLF_OPERATIONS} from './werewolf.js';

function gameStartProblem(s, players) {
  if (s.game === WEREWOLF) return wolfStartProblem(wolfSettings(s.wolfSettings),players.length);
  if (s.game === TIER) return startProblem(s.settings,players.length);
  if (isBattle(s.game)) return battleStartProblem(battleRoster(s).settings,players);
  const min = GAMES[s.game].min;
  return players.length < min ? `開始にはプレイヤーが${min}人以上必要です。` : '';
}

export function currentStartProblem(s,now) {
  if (!s.game || playing(s)) return '';
  const players = gameMembers(s);
  const game = GAMES[s.game];
  const mode = isBattle(s.game) ? battleRoster(s).settings.mode : s.settings.mode;
  const max = game.modeMax?.[mode] ?? game.max;
  const excess = players.length - max;
  const limit = game.min === max ? `このゲームは${max}人専用です。` :
    mode === 'boss' ? `ボス戦は${max}人専用です。` : `プレイヤーは${max}人までです。`;
  const countProblem = excess > 0 ? `${limit}${excess}人を観戦者にしてください。` : gameStartProblem(s,players);
  return [countProblem,players.some(p => !isOnline(p,now)) ? '切断中のプレイヤーがいます。' : ''].filter(Boolean).join(' ');
}

function changeScreen(s,game) {
  if (game !== HINT_GAME) delete s.hintSession;
  for (const p of s.players) delete p.wolfRecovery;
  s.game = game;
  s.scope = crypto.randomUUID();
  s.round = null;
  s.players = members(s);
  promoteEntrants(s);
  reconcilePlayerSettings(s);
  alignRoles(s);
}

export function checkScope(s,a) {
  requireGame(a.scope === s.scope && a.game === s.game,
    '画面が切り替わりました。最新の画面で操作してください。',409,'stale');
}

export function action(s, p, a, now) {
  const r = s.round;
  const host = s.host === p.id;
  checkScope(s,a);
  if (a.type === 'leave') return leave(s,p,now);
  if (['transfer','kick','participation','swapPlayers'].includes(a.type)) {
    const target = members(s).find(person => person.id === a.player);
    requireGame(host,'プレイヤーを管理できるのはホストです。',403,'forbidden');
    requireGame(target,'この参加者は現在ルームにいません。');
    if (a.type === 'transfer') {
      requireGame(target !== p && isOnline(target,now),'接続中の他の参加者にホストを譲渡してください。');
      s.host = target.id;
    } else if (a.type === 'kick') {
      requireGame(target !== p,'自分をキックすることはできません。');
      leave(s,target,now);
    } else if (a.type === 'participation') {
      requireGame(typeof a.spectating === 'boolean','参加区分が無効です。',400);
      requireGame(!playing(s) || !r.ids.includes(target.id),'対戦中のプレイヤーの参加区分は変更できません。');
      target.participation = a.spectating ? 'spectator' : playing(s) ? 'entrant' : 'player';
      reconcilePlayerSettings(s,{adjustParent:true});
    } else {
      requireGame(!playing(s),'対戦中はプレイヤー順を変更できません。');
      const other = members(s).find(person => person.id === a.other);
      requireGame(other && other !== target,'入れ替える2人を選んでください。');
      const first = s.players.indexOf(target), second = s.players.indexOf(other);
      [s.players[first],s.players[second]] = [s.players[second],s.players[first]];
      reconcilePlayerSettings(s,{orderChanged:true,adjustParent:true});
    }
    return;
  }
  if (a.type === 'commonSettings') {
    requireGame(host,'共通設定を変更できるのはホストです。');
    const timingKeys = Object.keys(TURN_GRACE_CHOICES).filter(key=>Object.hasOwn(a,key));
    const hasMinutes = Object.hasOwn(a,'minutes');
    requireGame(hasMinutes || timingKeys.length > 0,'共通設定が指定されていません。',400);
    if (hasMinutes) requireGame(HISTORY_MINUTES.includes(a.minutes),'履歴の保存期間が無効です。',400);
    if (timingKeys.length) {
      requireGame(!playing(s),'対戦中は通信猶予を変更できません。');
      for (const key of timingKeys) {
        requireGame(TURN_GRACE_CHOICES[key].includes(a[key]),'通信猶予が範囲外です。',400);
      }
    }
    if (hasMinutes) s.common.historyMinutes = a.minutes;
    for (const key of timingKeys) s.common[key] = a[key];
    return;
  }
  if (a.type === 'shuffle') {
    requireGame(host && !playing(s),'プレイヤー順を変更できるのは試合中以外のホストです。');
    const {mode,nominatedSetter:setter,nominatedParent:parent} = s.settings;
    const previous = s.players;
    s.players = s.game === TIER && hasParent(mode) && setter !== null && parent !== null
      ? shuffle(moveRolesFirst(s.players,setter,parent),0,1)
      : shuffle(s.players);
    reconcilePlayerSettings(s,{orderChanged:previous.some((entry,index)=>entry !== s.players[index])});
    return;
  }
  if (a.type === 'browse' || a.type === 'choose') {
    requireGame(host && !s.game && !r,'ゲームを選択できるのはロビーのホストです。');
    requireGame(Object.hasOwn(GAMES,a.choice),'ゲームが見つかりません。',400);
    if (a.type === 'browse') s.selectedGame = a.choice;
    else {
      requireGame(a.choice === s.selectedGame,'選択中のゲームが変わりました。');
      changeScreen(s,a.choice);
    }
    return;
  }
  if (isBattle(s.game) && a.type === 'battleMove') {
    requireGame(r?.id === a.round,'対戦が切り替わりました。',409,'battleClosed');
    submitBattleMove(r,p.id,a,now);
    return;
  }
  if (s.game === JOB_BATTLE && a.type === 'battleJob') {
    requireGame(r?.id === a.round,'対戦が切り替わりました。',409,'battleClosed');
    selectBattleJob(r,p.id,a.job,now);
    return;
  }
  if (isMemoryBattle(s.game) && a.type === 'memoryCard') {
    requireGame(r?.id === a.round,'対戦が切り替わりました。',409,'memoryClosed');
    submitMemoryCard(r,p.id,a,now,departedPlayers(s));
    return;
  }
  if (s.game === FOUR && a.type === 'fourColumn') {
    requireGame(r?.id === a.round,'対戦が切り替わりました。',409,'fourClosed');
    submitFour(r,p.id,a,now);
    return;
  }
  if (s.game === BLACK_WHITE_WAR && a.type === 'warCard') {
    requireGame(r && r.id === a.round,'対戦が切り替わりました。',409,'warClosed');
    submitWarCard(r,p.id,a,now);
    return;
  }
  if (s.game === NUMBER_CLASH && a.type === 'numberCard') {
    requireGame(r && r.id === a.round,'対戦が切り替わりました。',409,'numberClosed');
    submitNumberCard(r,p.id,a,now);
    return;
  }
  if (s.game === WEREWOLF && WOLF_OPERATIONS.includes(a.type)) {
    actWerewolf(r,p.id,a,now,host);
    return;
  }
  if (s.game === HINT_GAME && HINT_OPERATIONS.includes(a.type)) {
    actHint(s,p.id,a,now);
    return;
  }
  requireGame((r?.id ?? null) === a.round && (r?.version ?? 0) === a.version,
    'ゲームが進みました。最新の画面で操作してください。',409,'stale');
  if (a.type === 'lobby' || a.type === 'backSettings' || a.type === 'end') {
    requireGame(host && s.game && (a.type === 'lobby' || r) &&
      (a.type !== 'backSettings' || !playing(s)), '画面を移動できるのはホストです。');
    changeScreen(s,a.type === 'lobby' ? null : s.game);
  } else if (a.type === 'settings') {
    requireGame(host && (s.game === TIER || isBattle(s.game) || s.game === NUMBER_CLASH || s.game === BLACK_WHITE_WAR || s.game === HINT_GAME || s.game === FOUR || s.game === WEREWOLF || isMemoryBattle(s.game)) && !playing(s),
      '設定変更は開始前か結果画面のホストのみです。');
    if (isBattle(s.game)) {
      s[battleStorage(s.game).settings] = battleSettings(battleRoster(s).settings,a.settings,gameMembers(s).map(p => p.id),s.game === JOB_BATTLE);
    } else if (s.game === NUMBER_CLASH) {
      s.numberSettings = numberSettings({...NUMBER_DEFAULTS,...s.numberSettings},a.settings);
    } else if (s.game === HINT_GAME) {
      s.hintSettings = updateHintSettings(s.hintSettings,a.settings,gameMembers(s).map(p=>p.id));
    } else if (s.game === BLACK_WHITE_WAR) {
      s.warSettings = updateWarSettings({...WAR_DEFAULTS,...s.warSettings},a.settings);
    } else if (s.game === WEREWOLF) {
      s.wolfSettings = updateWolfSettings(s.wolfSettings,a.settings,gameMembers(s).length);
    } else if (s.game === FOUR) {
      s.fourSettings = fourSettings({...FOUR_DEFAULTS,...s.fourSettings},a.settings,gameMembers(s).map(p=>p.id));
    } else if (isMemoryBattle(s.game)) {
      const advanced = s.game === ADVANCED_MEMORY_BATTLE;
      const key = memorySettingsKey(advanced);
      s[key] = updateMemorySettings(s[key],a.settings,advanced);
    } else {
      s.settings = settingsFor(s,a.settings);
      alignRoles(s);
    }
  } else if (a.type === 'battleSwap' || a.type === 'battleRandom') {
    const {settings,teams} = battleRoster(s);
    requireGame(host && isBattle(s.game) && settings.mode === 'teams' && !r,'開始前にホストがチームを変更できます。');
    if (a.type === 'battleRandom') s[battleStorage(s.game).teams] = balanceTeams(shuffle(gameMembers(s).map(p => p.id)));
    else {
      const pink = teams.pink.indexOf(a.pink);
      const blue = teams.blue.indexOf(a.blue);
      requireGame(pink >= 0 && blue >= 0,'異なるチームから1人ずつ選んでください。');
      teams.pink[pink] = a.blue;
      teams.blue[blue] = a.pink;
      s[battleStorage(s.game).teams] = teams;
    }
  } else if (a.type === 'start') {
    requireGame(host && s.game && !playing(s), '開始できるのは待機中か結果画面のホストです。');
    const issue = currentStartProblem(s,now);
    requireGame(!issue,issue);
    let players = gameMembers(s);
    const ids = players.map(p => p.id);
    s.players = members(s);
    if (s.game === CIRCLE) s.round = startCircle(ids,s.host);
    else if (isBattle(s.game)) {
      const {settings,teams} = battleRoster(s);
      s.round = startBattle(ids,settings,balanceTeams(ids,teams),now,s.game === JOB_BATTLE,s.common);
    } else if (s.game === NUMBER_CLASH) {
      s.round = startNumberClash(ids,{...NUMBER_DEFAULTS,...s.numberSettings},now,s.common);
    } else if (s.game === HINT_GAME) {
      players = startHint(s,players);
    } else if (s.game === BLACK_WHITE_WAR) {
      s.round = startWar(ids,{...WAR_DEFAULTS,...s.warSettings},now,s.common);
    } else if (s.game === WEREWOLF) {
      s.round = startWerewolf(ids,wolfSettings(s.wolfSettings),now,s.common);
      for (const player of s.players) delete player.wolfRecovery;
      for (const player of players) player.wolfRecovery = player.token;
    } else if (s.game === FOUR) {
      s.round = startFour(ids,{...FOUR_DEFAULTS,...s.fourSettings},now,s.common);
    } else if (isMemoryBattle(s.game)) {
      const advanced = s.game === ADVANCED_MEMORY_BATTLE;
      s.round = startMemoryBattle(ids,s[memorySettingsKey(advanced)],now,s.common,Math.random,advanced);
    } else start(s,ids);
    s.round.colors = players.map(p => p.color);
    s.round.avatarIds = players.map(p => resolveAvatarId(p.avatarId,p.color));
    s.scope = s.round.id;
  } else if (s.game === CIRCLE) {
    requireGame(r && r.phase !== 'finished','次の対戦をお待ちください。');
    requireGame(r.ids.includes(p.id) || (host && a.type === 'next'), '観戦中はこの操作ができません。');
    r.host = s.host;
    requireGame(['place','bid','pass','reveal','lose','next'].includes(a.type),'不明な操作です。',400);
    actCircle(r,p.id,a);
  } else if (isBattle(s.game) || s.game === NUMBER_CLASH || s.game === BLACK_WHITE_WAR || s.game === HINT_GAME || s.game === FOUR || s.game === WEREWOLF || isMemoryBattle(s.game)) {
    requireGame(false,'不明な操作です。',400);
  } else {
    requireGame(r && (r.ids.includes(p.id) || (host && a.type === 'next')), '次のラウンドをお待ちください。');
    if (a.type === 'reroll' || a.type === 'topic') topicAction(r,p.id,a);
    else if (r.mode === 1) mode1(r,p.id,a,host);
    else if (r.mode === 4) consensus(r,p.id,a);
    else mode23(s,r,p.id,a,host,now);
  }
}

function actCircle(round,id,action) {
  if (action.type === 'reveal') {
    requireGame(Number.isInteger(action.target) && round.players[action.target],'プレイヤーを選んでください。',400);
    action = {...action,target:round.players[action.target].id};
  }
  circleAction(round,id,action);
  round.version++;
}
