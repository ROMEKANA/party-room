import {action,checkScope} from './game.js';
import {readHistory} from './history.js';
import {GameError, HEARTBEAT_MS, connected, departedPlayers, isExpired, join, playing, reconcile, requireGame} from './room.js';
import {update} from './store.js';
import {GAME_IDS,DEFAULT_GAME_ID} from '../web/games.js';
import {VERSION,newerVersion,validVersion} from '../web/version.js';
import {visible} from './visibility.js';


function progressTurn(s,now,games) {
  const game = games?.get(s.game);
  if (game && s.round) {
    if (game.advanceRoom) return game.advanceRoom(s,now);
    return game.advance?.(s.round,now,departedPlayers(s));
  }

}

// The immediately preceding release uses the same live match protocol.
const MIN_PROTOCOL_VERSION = '9.1.2';
const hideGame = (s,clientVersion,games) => {
  const game = s.game ?? s.selectedGame;
  const minimum = games?.get(game)?.minimumClient;
  return Boolean(minimum && newerVersion(minimum,clientVersion));
};
const lobbyView = s => ({...s,game:null,selectedGame:DEFAULT_GAME_ID,round:null});

const json = (value,status = 200) => Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
export async function api(request, db, now = Date.now(),games) {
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
        reconcile(s,now,games);
        const p = join(s,name,now,token,avatarId,games);
        progressTurn(s,now,games);
        const recovery = games?.get(s.game)?.seatRecovery?.(p);
        return {id:p.id,credentials:{token:p.token,...recovery},pruneHistory:true};
      },now,games);
      if (hideGame(updated.state,clientVersion,games)) updated.state = lobbyView(updated.state);
      return reply(updated,updated.result.id,now,games,updated.result.credentials);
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
      reconcile(s,now,games);
      const game = games?.get(s.game);
      if (!p) {
        if (game?.continueOnDisconnect) progressTurn(s,now,games);
        return {disconnected:true};
      }
      id = p.id;
      const wasPlaying = playing(s,games);
      progressTurn(s,now,games);
      if (isAction && game?.rejectActionOnFinish && wasPlaying && !playing(s,games)) {
        return {error:new GameError('対戦が終了しました。結果画面を確認してください。',409,'stale')};
      }
      if (isAction) {
        requireGame(typeof a.id === 'string' && /^[a-f0-9-]{36}$/i.test(a.id),'操作IDが無効です。',400);
        if (!p.last.includes(a.id)) {
          if (a.type !== 'leave' && (hideGame(s,clientVersion,games) || !playing(s,games) && newerVersion(VERSION,clientVersion))) {
            return {error:updateRequired()};
          }
          const historyOwner = [...(games?.values() ?? [])].find(game=>
            typeof a.type === 'string' && game.historyActions && Object.hasOwn(game.historyActions,a.type));
          const resetHistory = a.type === 'resetHistory' || historyOwner?.historyActions[a.type].records;
          if (resetHistory || historyOwner) {
            checkScope(s,a);
            requireGame(s.host === p.id,'履歴をリセットできるのはホストです。',403,'forbidden');
            if (historyOwner) requireGame(historyOwner.id === s.game,historyOwner.historyActionMessage);
            for (const game of games?.values() ?? []) {
              game.resetHistory?.(s,a,{owner:historyOwner === game,active:s.game === game.id && playing(s,games),
                records:Boolean(resetHistory)});
            }
            if (resetHistory) s.historyVersion = a.id;
          } else {
            try {
              action(s,p,a,now,games);
            } catch (error) {
              const keepProgress = typeof a.type === 'string' && [...(games?.values() ?? [])].some(({operations})=>
                operations && Object.hasOwn(operations,a.type) && operations[a.type].advanceOnError);
              if (!keepProgress || !(error instanceof GameError)) throw error;
              // A late or invalid action can still move a deadline forward for everyone.
              return {error};
            }
            progressTurn(s,now,games);
          }
          p.last = [...p.last.slice(-31),a.id];
          return {resetHistory,retentionChanged:a.type === 'resetCommonSettings' ||
            a.type === 'commonSettings' && Object.hasOwn(a,'minutes')};
        }
      }
      if (isHistory) return {pruneHistory:true};
    },now,games);
    requireGame(!updated.result?.disconnected,'同名での再接続、または退出により接続が終了しました。',401,'disconnected');
    if (updated.result?.error) throw updated.result.error;
    if (isHistory) {
      const {state} = updated;
      const game = searchParams.get('game');
      requireGame(game === null || game === 'all' || games?.has(game) || GAME_IDS.includes(game),'履歴の対象が無効です。',400);
      const record = await readHistory(db,now,history[1] ?? null,state.common.historyMinutes,
        game === 'all' ? null : game ?? state.game,games);
      if (!record) return json({error:'この履歴は削除されたか、表示期限が過ぎました。',code:'historyExpired'},404);
      return json({at:now,record});
    }
    if (a?.type === 'leave') return json({ok:true});
    const online = onlineMask(updated.state,now);
    const gameHidden = hideGame(updated.state,clientVersion,games);
    if (!protocolOutdated && !gameHidden && !isAction && request.headers.get('X-Room-Revision') === String(updated.revision) &&
        request.headers.get('X-Room-Online') === online) {
      return json({revision:updated.revision,at:now,version:VERSION,unchanged:true});
    }
    if (protocolOutdated || gameHidden) {
      // A minimal lobby view lets cached clients notice the new version.
      updated.state = lobbyView(updated.state);
    }
    return reply(updated,id,now,games);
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
function reply({state,revision},id,now,games,extra={}) {
  return json({revision,at:now,version:VERSION,online:onlineMask(state,now),state:visible(state,id,now,games),...extra});
}
