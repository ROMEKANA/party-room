import {action,checkScope} from './game.js';
import {readHistory} from './history.js';
import {GameError, HEARTBEAT_MS, connected, departedPlayers, isExpired, join, playing, reconcile, requireGame} from './room.js';
import {update} from './store.js';
import {GAME_IDS,BLACK_WHITE_WAR,HINT_GAME,FOUR,NUMBER_CLASH,TIER,WEREWOLF,isBattle,isMemoryBattle} from '../web/games.js';
import {VERSION,newerVersion,validVersion} from '../web/version.js';
import {visible} from './visibility.js';
import {advanceBattle} from './battle.js';
import {advanceHint,HINT_OPERATIONS} from './hint-game.js';
import {advanceWar} from './black-white-war.js';
import {advanceNumberClash} from './number-clash.js';
import {advanceFour} from './four.js';
import {advanceMemoryBattle} from './memory-battle.js';

import {advanceWerewolf,WOLF_OPERATIONS} from './werewolf.js';

function progressTurn(s,now) {
  if (s.game === HINT_GAME && s.round) return advanceHint(s,now);
  if (!s.round || !(isBattle(s.game) || s.game === NUMBER_CLASH || s.game === BLACK_WHITE_WAR || s.game === FOUR || s.game === WEREWOLF || isMemoryBattle(s.game))) return;
  const departed = departedPlayers(s);
  if (s.game === WEREWOLF) advanceWerewolf(s.round,now,departed);
  else if (s.game === BLACK_WHITE_WAR) advanceWar(s.round,now,departed);
  else if (s.game === NUMBER_CLASH) advanceNumberClash(s.round,now,departed);
  else if (s.game === FOUR) advanceFour(s.round,now,departed);
  else if (isMemoryBattle(s.game)) advanceMemoryBattle(s.round,now,departed);
  else advanceBattle(s.round,now,departed);
}

// The immediately preceding release uses the same live match protocol.
const MIN_PROTOCOL_VERSION = '9.1.2';
const WAR_PROTOCOL_VERSION = '10.0.0';
const HINT_PROTOCOL_VERSION = '11.0.0';
const hideGame = (s,clientVersion) => {
  const game = s.game ?? s.selectedGame;
  return game === BLACK_WHITE_WAR && newerVersion(WAR_PROTOCOL_VERSION,clientVersion) ||
    game === HINT_GAME && newerVersion(HINT_PROTOCOL_VERSION,clientVersion);
};
const lobbyView = s => ({...s,game:null,selectedGame:TIER,round:null});

const json = (value,status = 200) => Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
export async function api(request, db, now = Date.now()) {
  const {pathname:path,searchParams} = new URL(request.url);
  const clientVersion = request.headers.get('X-App-Version');
  const protocolOutdated = !validVersion(clientVersion) || newerVersion(MIN_PROTOCOL_VERSION,clientVersion);
  const updateRequired = ()=>new GameError('アプリを更新してください。',409,'updateRequired');
  try {
    if (path === '/api/version' && request.method === 'GET') return json({version:VERSION});
    if (path === '/api/join' && request.method === 'POST') {
      if (protocolOutdated) throw updateRequired();
      const {name,avatarId} = await body(request);
      const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9-]{36})$/i)?.[1];
      const updated = await update(db,s => {
        reconcile(s,now);
        const p = join(s,name,now,token,avatarId);
        progressTurn(s,now);
        return {id:p.id,token:p.token,wolfRecovery:p.wolfRecovery,pruneHistory:true};
      },now);
      if (hideGame(updated.state,clientVersion)) updated.state = lobbyView(updated.state);
      return reply(updated,updated.result.id,now,{token:updated.result.token,wolfRecovery:updated.result.wolfRecovery});
    }
    const isAction = path === '/api/action' && request.method === 'POST';
    const history = path.match(/^\/api\/history(?:\/([a-f0-9-]{36}))?$/i);
    const isHistory = request.method === 'GET' && history;
    if (!isAction && !isHistory && !(path === '/api/state' && request.method === 'GET')) {
      return json({error:'操作が見つかりません。'},404);
    }
    if (protocolOutdated && (isAction || isHistory)) throw updateRequired();
    const a = isAction ? await body(request) : null;
    const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9-]{36})$/i)?.[1];
    requireGame(token,'名前を入力して参加してください。',401,'disconnected');
    let id;
    const updated = await update(db,s => {
      const p = s.players.find(person => person.token === token && !person.left && !isExpired(person,now));
      if (p && (isAction || p.seen + HEARTBEAT_MS <= now)) p.seen = Math.max(p.seen,now);
      reconcile(s,now);
      if (!p) {
        if (s.game === HINT_GAME) progressTurn(s,now);
        return {disconnected:true};
      }
      id = p.id;
      const wasPlaying = playing(s);
      progressTurn(s,now);
      if (isAction && (s.game===WEREWOLF || s.game===BLACK_WHITE_WAR || s.game===HINT_GAME || isMemoryBattle(s.game)) && wasPlaying && !playing(s)) {
        return {error:new GameError('対戦が終了しました。結果画面を確認してください。',409,'stale')};
      }
      if (isAction) {
        requireGame(typeof a.id === 'string' && /^[a-f0-9-]{36}$/i.test(a.id),'操作IDが無効です。',400);
        if (!p.last.includes(a.id)) {
          if (a.type !== 'leave' && (hideGame(s,clientVersion) || !playing(s) && newerVersion(VERSION,clientVersion))) {
            return {error:updateRequired()};
          }
          const resetHistory = a.type === 'resetHistory' || a.type === 'resetWolfHistory';
          const resetWolfPoints = a.type === 'resetWolfPoints';
          if (resetHistory || resetWolfPoints) {
            checkScope(s,a);
            requireGame(s.host === p.id,'履歴をリセットできるのはホストです。',403,'forbidden');
            const wolfReset = a.type!=='resetHistory' || s.game===WEREWOLF || s.game===null;
            requireGame(!wolfReset || s.game!==WEREWOLF || !playing(s),'人狼ゲームの対戦中は消去できません。');
            requireGame(a.type==='resetHistory' || s.game===WEREWOLF,'人狼ゲームの設定を開いてください。');
            if (resetHistory) s.historyVersion = a.id;
            if (wolfReset) delete s.wolfTotals;
            if (resetHistory && wolfReset) delete s.wolfLatestEndedAt;
          } else {
            try {
              action(s,p,a,now);
            } catch (error) {
              if (!['battleMove','numberCard','fourColumn','memoryCard','warCard',...WOLF_OPERATIONS,...HINT_OPERATIONS].includes(a.type) || !(error instanceof GameError)) throw error;
              // A late or invalid action can still move a deadline forward for everyone.
              return {error};
            }
            progressTurn(s,now);
          }
          p.last = [...p.last.slice(-31),a.id];
          return {resetHistory,retentionChanged:a.type === 'commonSettings' && Object.hasOwn(a,'minutes')};
        }
      }
      if (isHistory) return {pruneHistory:true};
    },now);
    requireGame(!updated.result?.disconnected,'同名での再接続、または退出により接続が終了しました。',401,'disconnected');
    if (updated.result?.error) throw updated.result.error;
    if (isHistory) {
      const {state} = updated;
      const game = searchParams.get('game');
      requireGame(game === null || game === 'all' || GAME_IDS.includes(game),'履歴の対象が無効です。',400);
      const record = await readHistory(db,now,history[1] ?? null,state.common.historyMinutes,
        game === 'all' ? null : game ?? state.game);
      if (!record) return json({error:'この履歴は削除されたか、表示期限が過ぎました。',code:'historyExpired'},404);
      return json({at:now,record});
    }
    if (a?.type === 'leave') return json({ok:true});
    const online = onlineMask(updated.state,now);
    const gameHidden = hideGame(updated.state,clientVersion);
    if (!protocolOutdated && !gameHidden && !isAction && request.headers.get('X-Room-Revision') === String(updated.revision) &&
        request.headers.get('X-Room-Online') === online) {
      return json({revision:updated.revision,at:now,version:VERSION,unchanged:true});
    }
    if (protocolOutdated || gameHidden) {
      // A minimal lobby view lets cached clients notice the new version.
      updated.state = lobbyView(updated.state);
    }
    return reply(updated,id,now);
  } catch (error) {
    if (error instanceof GameError) return json({error:error.message,code:error.code},error.status);
    console.error('Tier Studio request failed',error);
    return json({error:'サーバーとの通信に失敗しました。',code:'server'},500);
  }
}
async function body(request) {
  const text = await request.text();
  requireGame(text.length <= 4096,'送信内容が長すぎます。',413);
  try {
    const value = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  throw new GameError('送信内容が無効です。',400);
}
function onlineMask(state,now) {
  return String(connected(state,now).reduce((mask,p)=>mask | (1 << p.color),0));
}
function reply({state,revision},id,now,extra={}) {
  return json({revision,at:now,version:VERSION,online:onlineMask(state,now),state:visible(state,id,now),...extra});
}
