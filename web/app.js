import {COLORS,MODES} from './config.js';
import {$,board,button,el,fit,progress,resultSummary,showLife,showProgress} from './board.js';
import {connect,storedAvatarId,storedName} from './sync.js';
import {PLAYER_NAME_ERROR,normalizePlayerName,resolveAvatarId,validPlayerName} from './player-profile.js';
import {avatarPicker,renderPlayers,roomPlayer} from './player-display.js';
import {consensusBoard,consensusCount,consensusOutcome} from './consensus.js';
import {placementProblem,remainingCards} from './placement.js';
import {isBattle,CIRCLE,FOUR,BLACK_WHITE_WAR,HINT_GAME,NUMBER_CLASH,GAMES,TIER,WEREWOLF,isMemoryBattle} from './games.js';
import {trackViewport} from './layout.js';
import {trackComposition,trackTextInput} from './text-input.js';
import {canOpenInputTest,showInputTest} from './input-check.js';
import {VERSION} from './version.js';
import {discardSounds,playSound,prepareSound,PUBLIC_SOUND,RESULT_SOUND,soundEnabled,setSoundEnabled} from './sound.js';
import {actionSound,isCurrentAction,publicSound} from './game-sounds.js';
import {lobby} from './party.js';
import {circlePlay,circleSettings} from './circle.js';
import {battlePlayerMark,battleSettings,battleUI} from './battle.js';
import {blackWhiteWarUI,warResult,warSettings} from './black-white-war.js';
import {hintPlayer,hintScore,hintSettings,hintUI} from './hint-game.js';
import {numberClashUI,numberSettings} from './number-clash.js';
import {fourPlayer,fourResult,fourSettings,fourUI} from './four.js';
import {dialogs,tierSettings} from './dialogs.js';
import {werewolfUI,wolfPlayer} from './werewolf.js';
import {memoryBattleUI,memoryPlayer,memoryResult,memorySettings} from './memory-battle.js';

let state = null, lastScreen = '', joining = false, inputTestScope;
const textInput = trackTextInput();
let resultRound, resultPlayer;
const battle = battleUI();
const numberClash = numberClashUI();
const war = blackWhiteWarUI();
const four = fourUI();
const hint = hintUI();
const memory = memoryBattleUI();
const werewolf = werewolfUI();
let roomRoster, swap;
let ownBoardRound, ownCardsHidden = false;
const panel = dialogs(()=>state,send,(id,game)=>sync.history(id,game),beginSwap,openInputTest);
const sync = connect((next,previous,fresh) => {
  if (next.scope !== previous?.scope || next.game !== previous?.game || next.me !== previous?.me) discardSounds();
  state = next;
  if (!previous || next.round?.id !== previous.round?.id || next.round?.version !== previous.round?.version ||
      next.round?.draftRevision !== previous.round?.draftRevision ||
      $('notice').dataset.connection === 'true') notice('');
  render();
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
new ResizeObserver(()=>fit()).observe($('board'));
trackViewport(document.documentElement,textInput.refresh);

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
  const {round,game,host,me} = s;
  const circle = game === CIRCLE && round;
  const parent = circle ? round.players[round.parent]?.name : round?.parent;
  const turn = circle ? round.players[round.turn]?.name : round?.turn;
  const players = s.players.map(player=>{
    const entry = roomPlayer(player,host);
    if (!s.playing || player.spectator) return {...entry,mark:null};
    const {id} = player;
    if (id === parent) entry.roles.push('親');
    if (id === turn) entry.roles.push('手番');
    const gamePlayer = s.roundPlayers?.find(p=>p.id === id);
    if (gamePlayer) entry.mark = gamePlayer.mark;
    if (isBattle(game)) {
      const fighter = round.players.find(p=>p.id === id);
      if (fighter) entry.mark = battlePlayerMark(round,fighter);
    } else if (game===WEREWOLF) {
      const shown = wolfPlayer(entry,round);
      return shown.dead ? {...shown,roles:[...entry.roles,'死亡']} : shown;
    } else if (isMemoryBattle(game)) return memoryPlayer(entry,round);
    else if (game===FOUR) return fourPlayer(entry,round.pieces,round.order);
    else if (game===HINT_GAME) return hintPlayer(entry,round);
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
  const start = button(round ? (game === HINT_GAME ? '続ける' : 'もう一度遊ぶ') : 'ゲーム開始',()=>send('start'),'primary');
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
  showInputTest($('input-test'),()=>closeInputTest(true));
}

function closeInputTest(focus = false) {
  inputTestScope = null;
  render();
  if (focus) $('menu').focus({preventScroll:true});
}

function render() {
  if (inputTestScope && (!canOpenInputTest(state) ||
      inputTestScope.scope !== state.scope || inputTestScope.me !== state.me)) inputTestScope = null;
  const testingInput = Boolean(inputTestScope);
  const testScreen = $('input-test');
  if (!testingInput && !testScreen.hidden) {
    testScreen.hidden = true;
    testScreen.replaceChildren();
  }
  const r = state?.round;
  if (ownBoardRound !== r?.id) {
    ownBoardRound = r?.id;
    ownCardsHidden = false;
  }
  $('entrance').hidden = Boolean(state);
  $('entrance-actions').hidden = Boolean(state);
  $('nav').hidden = $('players').hidden = !state || testingInput;
  const tierBoard = Boolean(state?.game === TIER && r);
  for (const id of ['intro','board','deck']) $(id).hidden = !tierBoard;
  $('party').hidden = !state || tierBoard || testingInput;
  $('rules').hidden = $('settings').hidden = !state?.game;
  app.classList.toggle('party-layout',Boolean(state && !tierBoard));
  const battleGame = isBattle(state?.game);
  if (!battleGame || !r) battle.reset();
  const numberGame = state?.game === NUMBER_CLASH;
  if (!numberGame || !r) numberClash.reset();
  const hintGame = state?.game === HINT_GAME;
  if (!hintGame || !r) hint.reset();
  const warGame = state?.game === BLACK_WHITE_WAR;
  if (!warGame || !state?.playing) war.reset();
  const fourGame = state?.game === FOUR;
  const memoryGame = isMemoryBattle(state?.game);
  const memoryBoard = memoryGame && r && (state.playing || r.finalBoard);
  if (!memoryBoard) memory.reset();
  const wolfGame = state?.game === WEREWOLF;
  document.documentElement.classList.toggle('wolf-game',wolfGame);
  document.documentElement.classList.toggle('wolf-night',wolfGame && r?.phase==='night');
  if (!wolfGame) werewolf.reset();
  if (!fourGame || !state?.playing) four.reset();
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
  const watching = s.players.find(p=>p.id===s.me)?.spectator;
  renderRoomPlayers(s);
  if (wolfGame) {
    lastScreen = '';
    const root = $('party');
    root.className = 'game-layout party-screen wolf-screen';
    werewolf.render(root,s,send,sync.serverNow,panel.open);
    panel.render();
    return;
  }
  if (hintGame && r) {
    const key = JSON.stringify(s);
    if (key !== lastScreen) {
      lastScreen = key;
      const root = $('party');
      root.className = 'game-layout party-screen hint-screen';
      hint.render(root,s,send,sync.serverNow,panel.open,partyActions);
    }
    panel.render();
    return;
  }
  if (!tierBoard) {
    const key = JSON.stringify(s);
    if (key !== lastScreen) {
      lastScreen = key;
      const root = $('party');
      if (memoryBoard) {
        root.className = 'game-layout party-screen memory-screen';
        if (root.dataset.memoryMatch !== r.id) root.replaceChildren();
        root.dataset.memoryMatch = r.id;
        memory.render(root,s,send,sync.serverNow,partyActions);
        panel.render();
        return;
      }
      if (fourGame && s.playing) {
        root.className = 'game-layout party-screen four-screen';
        if (root.dataset.fourMatch !== r.id) root.replaceChildren();
        root.dataset.fourMatch = r.id;
        four.render(root,s,send,sync.serverNow);
        panel.render();
        return;
      }
      if (warGame && s.playing) {
        root.className = 'game-layout party-screen war-screen';
        if (root.dataset.warMatch !== r.id) root.replaceChildren();
        root.dataset.warMatch = r.id;
        war.render(root,s,send,sync.serverNow);
        panel.render();
        return;
      }
      if (numberGame && s.playing) {
        root.className = 'game-layout party-screen number-screen';
        if (root.dataset.numberMatch !== r.id) root.replaceChildren();
        root.dataset.numberMatch = r.id;
        numberClash.render(root,s,send,sync.serverNow);
        panel.render();
        return;
      }
      delete root.dataset.warMatch;
      delete root.dataset.numberMatch;
      delete root.dataset.fourMatch;
      delete root.dataset.memoryMatch;
      root.replaceChildren();
      const roundClass = battleGame?'battle-screen':numberGame?'number-results':warGame?'war-results':fourGame?'four-results':memoryGame?'memory-results':'circle-screen';
      root.className = 'game-layout party-screen '+(!s.game?'lobby-screen':r?roundClass:'setup-screen');
      if (!s.game) lobby(root,s,send,(...args)=>panel.open(...args));
      else {
        const host = s.me===s.host;
        const title = el('h1','party-title',GAMES[s.game].title);
        if (watching) title.append(el('span','spectator-status','観戦中'));
        if (!r || (!battleGame && !fourGame) || watching) root.append(title);
        if (battleGame) {
          if (r) battle.render(root,s,send,sync.serverNow,panel.open);
          else battleSettings(root,s,send);
        } else if (hintGame) {
          root.prepend(hintScore(s.hintScore));
          hintSettings(root,s,send);
        } else if (warGame) {
          if (r) warResult(root,r);
          else warSettings(root,s,send);
        } else if (numberGame) {
          if (r) numberClash.render(root,s,send,sync.serverNow);
          else numberSettings(root,s,send);
        } else if (fourGame) {
          if (r) fourResult(root,r,s.roundPlayers);
          else fourSettings(root,s,send);
        } else if (memoryGame) {
          if (r) memoryResult(root,r);
          else memorySettings(root,s,send);
        } else if (r) circlePlay(root,r,send,host);
        else if (s.game===CIRCLE) circleSettings(root,s);
        else {
          const settings = el('div','setup-columns');
          const columns = [el('section','setup-fields'),el('section','setup-fields')];
          columns.forEach((column,index)=>tierSettings(column,s,index,null,
            patch=>send('settings',{settings:patch})));
          settings.append(...columns);
          root.append(settings);
        }
        const actions = partyActions(s,send);
        if (actions) root.append(actions);
        else if (!r && !host) root.append(el('p','deck-message',s.startProblem || 'ホストがゲームを開始します。'));
      }
    }
    panel.render();
    return;
  }
  const consensusResult = r?.mode===4 && r.phase==='result';
  if (consensusResult && resultRound!==r.id) {
    resultRound = r.id;
    resultPlayer = r.players.find(p=>p.id===s.me)?.id ?? r.players[0].id;
  }
  const ownBoard = r?.mode===4 && (r.final || (consensusResult && resultPlayer===s.me));
  const hideCards = Boolean(ownBoard && ownCardsHidden);
  $('board').classList.toggle('cards-hidden',hideCards);
  const key = JSON.stringify([s,consensusResult ? resultPlayer : null,hideCards]);
  if (lastScreen !== key) {
    lastScreen = key;
    const picker = $('tier-result-picker');
    picker.hidden = !consensusResult;
    if (consensusResult) tierResultPicker(picker,r);
    board(consensusResult ? {...s,round:{...r,cards:consensusBoard(r,resultPlayer)}} : s,card=>{
      const live = state.round;
      if (live?.mode===2 && live.canPlace && live.cards.some(c=>c.id===card.id&&c.placed)) {
        send('select',{card:card.id},live);
      } else if (live?.mode===4 && live.canPlace) panel.open('move',{card});
      else panel.open('preview',{card});
    });
    $('board-title').textContent = r?.topic || (r?.mode===3 && r.phase!=='topic' ? 'お題は？' : MODES[s.settings.mode]);
    $('board-title').title = r?.topic ?? '';
    $('progress-bar').parentElement.hidden = Boolean(consensusResult);
    if (consensusResult) $('progress').textContent = consensusCount(r);
    else if (r?.mode===4) {
      const input = r.phase==='input';
      const rest = input ? r.inputRemaining : r.remaining;
      const total = input ? r.cardsPerPlayer : r.total;
      $('progress').textContent = rest==null ? '' : `残り ${rest} / ${total} 枚`;
      $('progress-bar').style.width = rest==null ? '0%' : (1-rest/total)*100+'%';
    } else if (r) {
      const count = progress(r);
      showProgress(count,r.total,$('progress'),$('progress-bar'));
      if (r.mode===2 && r.phase==='placement') {
        $('progress').textContent = '残り '+remainingCards(r.total,count)+' / '+r.total+' 枚';
      }
    } else {
      $('progress').textContent = `${s.players.filter(p=>p.online).length} / 10 人`;
      $('progress-bar').style.width = '0%';
    }
    showLife(r,$('life'));
    $('phase-label').textContent = (watching?'観戦中 · ':'')+({
      topic:'お題決め',input:'カード入力',placement:'Tierを選択',vote:'投票中',
      turnResult:'カード判定',attemptResult:'回答判定',oral:'お題の推理',result:'ラウンド結果',
    }[r?.phase] ?? '参加者を待っています');
    deck(s,ownBoard,hideCards);
  }
  panel.render();
}
function tierResultPicker(root,round) {
  const index = round.players.findIndex(player=>player.id===resultPlayer);
  const choose = (id,focusIndex)=>{
    resultPlayer = id;
    render();
    root.children[focusIndex].focus({preventScroll:true});
  };
  const step = (offset,focusIndex,label,symbol)=>{
    const next = button(symbol,()=>{
      choose(round.players[(index+offset+round.players.length)%round.players.length].id,focusIndex);
    });
    next.setAttribute('aria-label',label);
    return next;
  };
  const people = el('select');
  people.setAttribute('aria-label','表示するTier表');
  for (const {id} of round.players) {
    const option = el('option','',id+'のTier表');
    option.value = id;
    option.selected = id === resultPlayer;
    people.append(option);
  }
  people.onchange = ()=>choose(people.value,1);
  root.replaceChildren(step(-1,0,'前のTier表','‹'),people,step(1,2,'次のTier表','›'));
}

function deck(s,ownBoard,hideCards) {
  const r = s.round, host = s.host===s.me, area = $('current'), choices = $('choices');
  const prior = area.querySelector('.hero-card')?.dataset.card;
  area.replaceChildren();
  choices.replaceChildren();
  choices.style.setProperty('--tier-count',s.tiers.length);
  const label = value => {$('deck-label').textContent = value;};
  const line = value => area.append(el('p','deck-message',value));
  const add = (name,cb,kind='control') => {
    const control = button(name,cb,kind);
    choices.append(control);
    choices.classList.add('actions');
    return control;
  };
  const act = (type,fields={})=>send(type,fields,r);
  const fullBoard = (r?.mode===2 || r?.mode===4) &&
    (['attemptResult','result'].includes(r.phase) || (r.phase==='placement' && r.cards.filter(c=>c.placed).length===r.total));
  $('deck').classList.toggle('full-board',fullBoard);
  const toggleOwnBoard = () => {
    const control = add(hideCards?'自分のTier表を表示':'自分のTier表を非表示',()=>{
      ownCardsHidden = !ownCardsHidden;
      render();
      $('toggle-own-board').focus({preventScroll:true});
    },'primary');
    control.id = 'toggle-own-board';
  };
  const nextRound = () => {
    if (host) {
      add('もう一度遊ぶ',()=>act('start'),'primary').disabled=Boolean(s.startProblem);
      add('設定に戻る',()=>act('backSettings'));
      add('ロビーに戻る',()=>act('lobby'));
    }
  };
  choices.classList.remove('actions');
  area.classList.toggle('has-card',Boolean(r?.current && ['placement','vote'].includes(r.phase)));
  if (!r) {
    label('待機中');
    line(s.startProblem || (host?'準備ができたらゲームを開始できます。':'ホストがゲームを開始します。'));
    if (host) add('ゲーム開始',()=>act('start'),'primary').disabled=Boolean(s.startProblem);
  } else if (r.phase==='topic') {
    label('お題');
    line(r.setter+'さんがお題を選んでいます。');
  } else if (r.phase==='input') {
    label('単語を準備中');
    line(r.mode===1 ? r.turn+'さんが入力中です。' : r.mode===4
      ? '全員のカードがそろうまでお待ちください。' : '子が秘密Tierに沿って単語を入力しています。');
    if (r.mode===4 && r.ownCards?.length) add('自分の投稿を確認・修正',()=>panel.open('ownCards'));
  } else if (r.phase==='placement' || r.phase==='vote') {
    if (r.mode===4 && r.final) {
      label('提出完了');
      line('ほかのプレイヤーを待っています。');
      toggleOwnBoard();
      return;
    }
    if (r.mode===4 && !r.canPlace) {
      label('Tier表を作成中');
      line('参加者がそれぞれのTier表を作っています。');
      return;
    }
    label(r.phase==='vote'?'仮配置を投票中':r.mode===2?'親がカードを配置':'このカードは、どのTier？');
    if (r.current) {
      const hero = button(r.current.word,()=>panel.open('preview',{card:r.current}),'hero-card');
      hero.dataset.card = r.current.id;
      if (prior===r.current.id) hero.style.animation='none';
      area.append(hero);
    } else line('すべてのカードを配置しました。');
    if (r.feedback?.rejected) label('候補は否決されました。別のTierを提案できます。');
    if (r.canPlace && r.current) {
      for (const tier of s.tiers) {
        const b = button(tier,()=>{
          act(r.mode===1?'propose':'place',{tier,card:r.current.id});
        },'choice');
        b.style.setProperty('--tier',COLORS[tier]);
        b.setAttribute('aria-label',tier+'に配置');
        b.disabled = r.excluded.includes(tier);
        choices.append(b);
      }
    }
    if (r.canSubmit) add(r.mode===4?'最終確定':'回答を提出',()=>{
      const issue = placementProblem(s.tiers,r.cards.filter(card=>card.placed).map(card=>card.placed),r.total);
      if (issue) notice(issue);
      else panel.open('submit');
    },'primary');
  } else if (r.phase==='turnResult') {
    const f=r.feedback;
    label(f.correct?'正解！':'不正解');
    line(f.word+' · 提案 '+f.tier+(f.answer?' ／ 正解 '+f.answer:' ／ 同じカードで再挑戦'));
    if (host) add(r.fixed===r.total?'結果へ':f.answer?'次へ':'再挑戦',()=>act('next'),'primary');
  } else if (r.phase==='attemptResult') {
    label(r.target==null?'回答の判定':'目標正答率に届きませんでした');
    line(r.target==null ? `正解は ${r.feedback.score} / ${r.total} 枚 · 提出 ${r.attempts} 回`
      : resultSummary({...r,correctCount:r.feedback.score}));
    if (host) add(r.feedback.done?'結果へ':'再挑戦',()=>act('next'),'primary');
  } else if (r.phase==='oral') {
    label('口頭で回答');
    line(r.parent+'さんがTier表からお題を当てます。');
    if (r.canJudge) add('正誤を判定',()=>panel.open('judge'),'primary');
  } else if (r.phase==='result') {
    label(r.mode===4 ? consensusOutcome(r.result) : r.result.win?'クリア！':'ラウンド終了 · 失敗');
    if (r.mode!==4) line(resultSummary({...r,correctCount:r.feedback?.score}));
    if (r.mode!==4) {
      const players = el('ul','tier-result-scores');
      players.setAttribute('aria-label','対戦時の参加者');
      for (const {id} of s.roundPlayers) {
        const points = r.scores ? ' '+(r.scores[id] ?? 0)+'点' : '';
        const role = id===r.parent ? '（親）' : '';
        players.append(el('li','',id+role+points));
      }
      area.append(players);
    }
    if (r.mode===1 && r.history.length) add('誤答の詳細',()=>panel.open('history'));
    if (host && s.startProblem) line(s.startProblem);
    if (ownBoard) toggleOwnBoard();
    nextRound();
  }
}
render();
