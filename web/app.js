import {$,button,el} from './core/dom.js';
import {connect,storedAvatarId,storedName} from './sync.js';
import {PLAYER_NAME_ERROR,normalizePlayerName,resolveAvatarId,validPlayerName} from '../shared/core/player-profile.js';
import {avatarPicker,renderPlayers,roomPlayer} from './player-display.js';
import {GAMES} from './games.js';
import {trackComposition,trackTextInput} from './text-input.js';
import {canOpenInputTest,showInputTest} from './input-check.js';
import {VERSION} from './version.js';
import {discardSounds,playSound,prepareSound,PUBLIC_SOUND,RESULT_SOUND,soundEnabled,setSoundEnabled} from './sound.js';
import {actionSound,isCurrentAction,publicSound} from './game-sounds.js';
import {lobby} from './party.js';
import {clientGames} from './core/game-registration.js';
import {registeredScreen} from './core/registered-screen.js';
import {dialogs} from './dialogs.js';

let state = null, lastScreen = '', joining = false, inputTestScope, disposeInputTest;
const textInput = trackTextInput();
let activeRegistration, registeredView, registeredMount;
let roomRoster, swap;
const panel = dialogs(()=>state,send,(id,game)=>sync.history(id,game),beginSwap,openInputTest,()=>sync.serverNow());
const sync = connect((next,previous,fresh) => {
  if (next.scope !== previous?.scope || next.game !== previous?.game || next.me !== previous?.me) discardSounds();
  state = next;
  if (!previous || next.round?.id !== previous.round?.id || next.round?.version !== previous.round?.version ||
      next.round?.draftRevision !== previous.round?.draftRevision ||
      $('notice').dataset.connection === 'true') notice('');
  render(fresh);
  if (fresh) {
    const cue = publicSound(next,previous);
    if (cue) playSound(cue,false,['finish','draw','specialWin'].includes(cue) ? RESULT_SOUND : PUBLIC_SOUND);
  }
}, (message,network) => {
  if (network) {
    discardSounds();
    if ($('notice').dataset.connection !== 'true') textInput.end();
    if (inputTestScope) closeInputTest();
  }
  if (network || !panel.error(message)) notice(message,network);
}, message => {
  discardSounds();
  if (state) picker.select(resolveAvatarId(storedAvatarId()));
  state = null;
  $('join-error').textContent = message;
  render();
},(version,s)=>{
  const overlay = $('update-overlay');
  if (!version) {
    if (overlay.open) overlay.close();
    return;
  }
  $('update-version').textContent = `現在のバージョン ${VERSION} ／ 最新バージョン ${version}`;
  $('update-reconnect').hidden = !s;
  $('update-now').onclick = ()=>sync.refresh(version);
  if (!overlay.open) overlay.showModal();
});
$('update-overlay').addEventListener('cancel',event=>event.preventDefault());
$('brand-version').textContent = 'ver'+VERSION;
$('brand-version').setAttribute('aria-label','ver'+VERSION+'のアップデート情報を開く');
const soundToggle = $('sound-toggle');
function paintSoundToggle() {
  soundToggle.setAttribute('aria-pressed',String(soundEnabled()));
}
soundToggle.onclick = ()=>{
  setSoundEnabled(!soundEnabled());
  paintSoundToggle();
};
paintSoundToggle();
async function send(type,fields = {},base = state?.round) {
  const game = state?.game;
  const kind = actionSound(game,type);
  const confirm = kind && prepareSound(kind);
  const accepted = await sync.send(type,fields,base);
  if (accepted && confirm && isCurrentAction(game,type,fields,base,state)) confirm();
  return accepted;
}

function notice(message,network = false) {
  $('notice').dataset.connection = String(network);
  $('notice').textContent = message;
  $('notice').hidden = !message;
}
$('name').value = storedName();
const nameComposition = trackComposition($('name'));
const picker = avatarPicker($('avatar-picker'),storedAvatarId());
$('join').onsubmit = async event => {
  event.preventDefault();
  if (joining || nameComposition.blocksSubmit()) return;
  const name = normalizePlayerName($('name').value);
  // The server checks whether a legacy name belongs to a current room or match member.
  if (!validPlayerName(name,true)) {
    $('join-error').textContent = PLAYER_NAME_ERROR;
    return;
  }
  joining = true;
  const submit = event.submitter ?? event.currentTarget.querySelector('[type=submit]');
  submit.disabled = $('avatar-fieldset').disabled = true;
  try {
    await sync.join(name,picker.value());
    $('join-error').textContent = '';
  } catch (error) {
    $('join-error').textContent = error.code?error.message:'接続できませんでした。もう一度お試しください。';
  } finally {
    submit.disabled = $('avatar-fieldset').disabled = false;
    joining = false;
  }
};
for (const id of ['settings','rules','menu','roundHistory']) $(id).onclick = ()=>panel.open(id);
for (const id of ['brand-version','release-history']) {
  $(id).onclick = event=>panel.open('releaseHistory',{trigger:event.currentTarget.id});
}

let wakeLock = null, wakeLockPending = false;
async function keepScreenAwake() {
  if (!navigator.wakeLock || document.visibilityState !== 'visible' ||
      wakeLockPending || (wakeLock && !wakeLock.released)) return;
  wakeLockPending = true;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    // The browser or OS can deny the request, for example in low power mode.
  } finally {
    wakeLockPending = false;
  }
}
document.addEventListener('visibilitychange',keepScreenAwake);
document.addEventListener('pointerdown',keepScreenAwake,{passive:true});
window.addEventListener('pageshow',keepScreenAwake);
keepScreenAwake();

const app = document.querySelector('.app');
const swapShade = $('player-swap-shade');
const swapCancel = $('player-swap-cancel');
swapCancel.onclick = ()=>endSwap(true);
document.addEventListener('keydown',event=>{
  if (event.key==='Escape' && swap) endSwap(true);
});

function paintSwap() {
  swapShade.hidden = swapCancel.hidden = !swap;
  app.classList.toggle('swapping-players',Boolean(swap));
  for (const child of app.children) {
    if (!['players','player-swap-cancel','player-swap-shade'].includes(child.id)) child.inert = Boolean(swap);
  }
}

function beginSwap(id) {
  if (!state || state.me !== state.host || state.playing || !state.players.some(p=>p.id===id)) return;
  swap = {id,scope:state.scope};
  paintSwap();
  renderRoomPlayers(state);
  $('players').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
}

function endSwap(focus = false) {
  const selected = swap?.id;
  swap = null;
  paintSwap();
  if (state) renderRoomPlayers(state);
  if (focus) [...$('players').children].find(player=>player.dataset.player===selected)?.focus({preventScroll:true});
}

function pickRoomPlayer(id) {
  if (!swap) return panel.open('player',{id});
  const first = swap.id;
  endSwap(true);
  if (first !== id) void send('swapPlayers',{player:first,other:id});
}

function renderRoomPlayers(s) {
  const {game,host,me} = s;
  const registration = clientGames.get(game);
  const players = s.players.map(player=>{
    const entry = roomPlayer(player,host);
    if (player.spectator) return {...entry,mark:null};
    if (!s.playing) {
      entry.mark = null;
      return registration?.playerOutsideRound ? registration.player?.(entry,s) ?? entry : entry;
    }
    const {id} = player;
    const gamePlayer = s.roundPlayers?.find(p=>p.id === id);
    if (gamePlayer) entry.mark = gamePlayer.mark;
    if (registration) return registration.player?.(entry,s) ?? entry;
    return entry;
  });
  const key = JSON.stringify([players,me,host,swap?.id]);
  if (key === roomRoster) return;
  roomRoster = key;
  const root = $('players');
  const focused = root.contains(document.activeElement) ? document.activeElement.dataset.player : null;
  renderPlayers(root,players,{me,select:me===host ? pickRoomPlayer : null,selected:swap?.id,menu:!swap,
    selectionLabel:id=>swap ? id+'を入れ替え先に選ぶ' : id+'のプレイヤー操作'});
  [...root.children].forEach((element,index)=>{
    element.dataset.player = players[index].id;
    if (players[index].id === focused) element.focus({preventScroll:true});
  });
}

function partyActions({me,host,playing,round,startProblem,game},send) {
  if (me !== host || playing) return null;
  const actions = el('div','party-actions');
  const start = button(round ? (clientGames.get(game)?.resultButton ?? 'もう一度遊ぶ') : 'ゲーム開始',()=>send('start'),'primary');
  start.disabled = Boolean(startProblem);
  actions.append(start);
  if (round) actions.append(button('設定に戻る',()=>send('backSettings')));
  actions.append(button('ロビーに戻る',()=>send('lobby')));
  if (!startProblem) return actions;
  const footer = el('div','party-start');
  footer.append(el('p','deck-message',startProblem),actions);
  return footer;
}

function openInputTest() {
  if (!canOpenInputTest(state) || $('notice').dataset.connection === 'true') return;
  inputTestScope = {scope:state.scope,me:state.me};
  render();
  disposeInputTest = showInputTest($('input-test'),()=>closeInputTest(true),textInput.diagnostics);
}

function closeInputTest(focus = false) {
  inputTestScope = null;
  render();
  if (focus) $('menu').focus({preventScroll:true});
}

function render(fresh = false) {
  if (inputTestScope && (!canOpenInputTest(state) ||
      inputTestScope.scope !== state.scope || inputTestScope.me !== state.me)) inputTestScope = null;
  const testingInput = Boolean(inputTestScope);
  const testScreen = $('input-test');
  if (!testingInput && !testScreen.hidden) {
    disposeInputTest?.();
    disposeInputTest = null;
    testScreen.hidden = true;
    testScreen.replaceChildren();
  }
  const r = state?.round;
  $('entrance').hidden = Boolean(state);
  $('entrance-actions').hidden = Boolean(state);
  $('nav').hidden = $('players').hidden = !state || testingInput;
  const registration = clientGames.get(state?.game);
  const roomBoard = Boolean(registration?.screen?.roomBoard && r);
  for (const region of document.querySelectorAll('[data-room-board]')) region.hidden = !roomBoard;
  $('party').hidden = !state || roomBoard || testingInput;
  $('rules').hidden = $('settings').hidden = !state?.game;
  app.classList.toggle('party-layout',Boolean(state && !roomBoard));
  if (registration !== activeRegistration) {
    activeRegistration?.appearance?.(document.documentElement,null);
    registeredView?.reset?.();
    registeredView?.dispose?.();
    activeRegistration = registration;
    registeredView = registration?.create({getState:()=>state,send,panel,notice});
    registeredMount = null;
  }
  registration?.appearance?.(document.documentElement,state);
  if (swap && (!state || swap.scope!==state.scope || state.me!==state.host || state.playing ||
      !state.players.some(p=>p.id===swap.id))) endSwap();
  if (!state) {
    lastScreen = '';
    notice('');
    panel.render();
    return;
  }
  if (testingInput) {
    panel.render();
    return;
  }
  const s = state;
  renderRoomPlayers(s);
  if (roomBoard) {
    registeredView.renderBoard(s);
    panel.render();
    return;
  }
  if (registration) {
    const root = $('party');
    const viewKey = JSON.stringify([s.scope,r?.id]);
    const key = JSON.stringify(s);
    if (key !== lastScreen) {
      if (viewKey !== registeredMount) {
        registeredView.reset?.();
        root.replaceChildren();
        registeredMount = viewKey;
      }
      lastScreen = key;
      registeredScreen(root,s,GAMES[s.game].title,registration,registeredView,{
        send,serverNow:sync.serverNow,readState:()=>state,controls:partyActions,open:panel.open,fresh,
      });
    }
    panel.render();
    return;
  }
  const key = JSON.stringify(s);
  if (key !== lastScreen) {
    lastScreen = key;
    const root = $('party');
    root.replaceChildren();
    root.className = 'game-layout party-screen lobby-screen';
    lobby(root,s,send,panel.open);
  }
  panel.render();
}
