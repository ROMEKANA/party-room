import {VERSION,newerVersion} from './version.js';
import {isAvatarId} from './player-profile.js';
import {HINT_GAME,WEREWOLF} from './games.js';
import {readStorage,writeStorage} from './storage.js';

const WOLF_RECOVERY = 'party-room-wolf-recovery:';
const TOKEN = 'tier-studio-session';
const NAME = 'tier-studio-name';
const AVATAR = 'party-room-avatar';
const REFRESH = 'party-room-refresh';
const MAX_AUDIBLE_RTT_MS = 1200;
const device = 'localStorage', session = 'sessionStorage';
export const storedName = () => readStorage(device,NAME) ?? '';
export const storedAvatarId = () => readStorage(device,AVATAR);
function wolfRecovery(name) {
  try { return JSON.parse(readStorage(device,WOLF_RECOVERY+name)); } catch { return null; }
}

const makeId = () => globalThis.crypto.randomUUID?.() ??
  '10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c =>
    (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c)/4)))).toString(16));

export function connect(onState,onError,onClose,onUpdate) {
  let token = readStorage(session,TOKEN), generation = 0, timer, state, revision = -1, at = -1, online;
  let visibilityEpoch = 0, audioBaseline = true;
  let timeOffset = Date.now()-performance.now();
  let pending = false, polling = false, failures = 0, published = VERSION, refreshName = null;
  const refreshed = readStorage(session,REFRESH);
  if (refreshed) {
    try { refreshName = JSON.parse(refreshed).name; } catch {}
  }
  const available = () => newerVersion(published);
  function notifyUpdate() {
    onUpdate(available() && !state?.playing ? published : null,state);
  }
  function stop(message) {
    generation++;
    token = null;
    state = null;
    revision = at = -1;
    failures = 0;
    audioBaseline = true;
    pending = false;
    writeStorage(session,TOKEN,null);
    clearTimeout(timer);
    onClose(message);
    notifyUpdate();
    schedule();
  }
  async function request(path, payload, auth = token, headers = {}) {
    headers['X-App-Version'] = VERSION;
    if (auth) headers.Authorization = 'Bearer '+auth;
    if (payload) headers['Content-Type'] = 'application/json';
    const started = performance.now();
    const response = await fetch('/api/'+path,{method:payload?'POST':'GET',headers,
      body:payload?JSON.stringify(payload):undefined,signal:AbortSignal.timeout(6000),cache:'no-store'});
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error),{code:data.code});
    const elapsed = performance.now()-started;
    return {...data,clockMidpoint:started+elapsed/2,roundTripMs:elapsed};
  }
  function accept(data,epoch = visibilityEpoch) {
    if (newerVersion(data.version,published)) published = data.version;
    if (data.revision != null && (data.revision > revision || data.revision === revision && data.at >= at)) {
      revision = data.revision;
      at = data.at;
      timeOffset = at-data.clockMidpoint;
      const inForeground = epoch === visibilityEpoch && !document.hidden;
      const fresh = inForeground && !audioBaseline && !failures &&
        data.roundTripMs < MAX_AUDIBLE_RTT_MS;
      if (inForeground) audioBaseline = false;
      if (data.state) {
        online = data.online;
        const old = state;
        state = data.state;
        if (token && (state.game===WEREWOLF || state.game===HINT_GAME) && (!state.round || state.round.participant)) {
          const round = state.round?.id ?? null;
          if (data.wolfRecovery || wolfRecovery(state.me)?.round!==round) {
            writeStorage(device,WOLF_RECOVERY+state.me,JSON.stringify({round,key:data.wolfRecovery ?? token}));
          }
        }
        onState(state,old,fresh);
      } else if (data.unchanged && failures) onState(state,state,false);
    }
    notifyUpdate();
  }
  function delay() {
    if (!token) return 60_000;
    const base = document.hidden ? 4800 : state?.playing ? 450 : 1400;
    return Math.min(8000,base * 2**Math.min(failures,5));
  }
  function schedule(wait = delay()) {
    clearTimeout(timer);
    timer = setTimeout(poll,wait);
  }
  async function poll() {
    if (polling) return;
    polling = true;
    const g = generation, epoch = visibilityEpoch;
    try {
      const headers = token && online != null ? {'X-Room-Revision':String(revision),'X-Room-Online':online} : {};
      const data = await request(token ? 'state' : 'version',null,token,headers);
      if (g === generation) {
        accept(data,epoch);
        failures = 0;
      }
    } catch (error) {
      if (g !== generation) return;
      if (error.code === 'disconnected') return stop(error.message);
      failures++;
      audioBaseline = true;
      if (token) onError('接続を確認中です。復帰するとゲームを再開します。',true);
    } finally {
      polling = false;
      if (g === generation) schedule(epoch !== visibilityEpoch && !document.hidden ? 0 : undefined);
      else if (token) schedule(0);
    }
  }
  async function join(name, avatarId, automatic = false) {
    if (!automatic && available()) throw Object.assign(new Error('アプリを更新してください。'),{code:'updateRequired'});
    const key = wolfRecovery(name)?.key ?? (automatic?token:null);
    const data = await request('join',{name,avatarId},key);
    generation++;
    revision = at = -1;
    token = data.token;
    state = null;
    audioBaseline = true;
    writeStorage(session,TOKEN,token);
    writeStorage(device,NAME,data.state.me);
    const joinedAvatar = data.state.players?.find(p=>p.id === data.state.me)?.avatarId ?? avatarId;
    if (isAvatarId(joinedAvatar)) writeStorage(device,AVATAR,joinedAvatar);
    accept(data);
    schedule();
  }
  function resumePolling() {
    visibilityEpoch++;
    audioBaseline = true;
    if (!document.hidden) schedule(0);
  }
  document.addEventListener('visibilitychange',resumePolling);
  window.addEventListener('pageshow',resumePolling);
  window.addEventListener('online',resumePolling);
  queueMicrotask(async()=>{
    if (refreshed) {
      const target = (()=>{try { return JSON.parse(refreshed).version; } catch { return null; }})();
      writeStorage(session,REFRESH,null);
      if (newerVersion(target)) {
        published = target;
        notifyUpdate();
      } else if (refreshName) {
        try { await join(refreshName,undefined,true); refreshName = null; }
        catch (error) {
          stop('更新後に再接続できませんでした。名前を確認して、もう一度参加してください。');
        }
      }
    }
    schedule(0);
  });
  return {
    join,
    serverNow:()=>performance.now()+timeOffset,
    refresh(version) {
      writeStorage(session,REFRESH,JSON.stringify({version,name:state?.me ?? refreshName}));
      const url = new URL(location.href);
      url.searchParams.set('version',version+'-'+Date.now());
      location.replace(url);
    },
    async history(id,game) {
      const g = generation;
      try {
        const path = id ? 'history/'+encodeURIComponent(id) : 'history';
        return await request(game === undefined ? path : path+'?game='+encodeURIComponent(game ?? 'all'));
      } catch (error) {
        if (error.code === 'disconnected' && g === generation) stop(error.message);
        throw error;
      }
    },
    async send(type,fields = {},base = state?.round) {
      const independentMove = ['battleMove','fourColumn','memoryCard','numberCard','warCard','hintSubmit','hintAnswer'].includes(type);
      if (!token || (!independentMove && pending) || (available() && !state?.playing && type !== 'leave')) return false;
      const g = generation, epoch = visibilityEpoch;
      if (!independentMove) pending = true;
      const payload = {id:makeId(),type,game:state.game,scope:state.scope,
        round:base?.id??null,version:base?.version??0,
        ...(base?.draftRevision != null ? {draftRevision:base.draftRevision} : {}),...fields};
      try {
        let data;
        try {data = await request('action',payload);}
        catch (error) {
          if (error.code && error.code !== 'busy') throw error;
          if (g !== generation) return false;
          data = await request('action',payload);
        }
        if (g !== generation) return false;
        if (type === 'leave') stop('');
        else accept(data,epoch);
        return true;
      } catch (error) {
        if (g !== generation) return false;
        if (error.code === 'disconnected') stop(error.message);
        else if (independentMove && ['battleClosed','fourClosed','memoryClosed','numberClosed','warClosed','hintClosed','stale'].includes(error.code)) schedule(0);
        else if (error.code === 'updateRequired' || error.code === 'stale') {
          onError(error.message,false);
          schedule(0);
        } else onError(error.code ? error.message : '通信できませんでした。接続を確認してください。',false);
        return false;
      } finally {
        if (g === generation && !independentMove) pending = false;
      }
    },
  };
}
