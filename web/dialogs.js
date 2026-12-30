import {holdButton} from './hold.js';
import {playerDisplay,roomPlayer} from './player-display.js';
import {$,button,el} from './core/dom.js';
import {historyDetail,historyList} from './history.js';
import {GAMES,GAME_IDS} from './games.js';
import {clientGames} from './core/game-registration.js';
import {registeredSettings} from './core/registered-screen.js';
import {gameCard} from './party.js';
import {releaseHistory} from './releases.js';
import {createTopicPicker} from './components/topic-picker.js';
import {renderSettingRows} from './components/settings.js';
import {ROOM_SETTINGS} from '../shared/core/room-settings.js';
import {playSound} from './sound.js';
import {canOpenInputTest} from './input-check.js';

const resetSettingsActions = {
  settings:{type:'resetGameSettings',message:'このゲームの設定を初期値に戻します。よろしいですか？'},
  commonSettings:{type:'resetCommonSettings',
    message:'ルームの共通設定を初期値に戻します。保存期間を超えた履歴は期限切れになります。よろしいですか？'},
};

const canResetSettings = (view,s)=>Boolean(s && view.scope === s.scope && view.game === s.game && s.host === s.me && !s.playing &&
  (view.kind === 'commonSettings' || view.kind === 'settings' && view.data.fromMenu && s.game));
const resetTarget = s=>({game:s.game,scope:s.scope,hostEpoch:s.hostEpoch ?? null,
  round:s.round?.id ?? null,version:s.round?.version ?? 0});
const resetTargetIsCurrent = (view,s)=>canResetSettings(view,s) &&
  Object.entries(resetTarget(s)).every(([key,value])=>view.reset.target[key] === value);

export function dialogs(getState,send,loadHistory,swapPlayers,openInputTest,serverNow) {
  const overlay = $('overlay'), dialog = $('dialog'), peekButton = $('peek-board');
  let panel = null, lastKey = '', problem = '', tab = 0;
  let historyTimer, topicEditor;
  const historyBoard = new ResizeObserver(entries=>entries.forEach(({target})=>
    clientGames.get(panel?.record?.gameId)?.fitHistory?.(target)));
  const readingPanels = ['rules','ruleList','roundHistory','releaseHistory'];
  const stablePanels = ['settings','menu','resetHistory','gameList','commonSettings','playerManagement','player','confirmPlayer'];
  const refreshOnReturn = () => {
    if (!document.hidden && panel?.kind === 'roundHistory') refreshHistory(panel);
  };
  document.addEventListener('visibilitychange',refreshOnReturn);

  async function refreshHistory(view) {
    const request = Symbol();
    view.request = request;
    const id = view.selected;
    try {
      const {at,record} = await loadHistory(id,view.game);
      if (panel !== view || view.request !== request) return;
      view.error = '';
      if (id) view.record = record;
      else {
        view.scrollTop = dialog.querySelector('.history-list')?.scrollTop ?? view.scrollTop;
        view.list = record;
      }
      const next = id ? record.expiresAt : Math.min(...record.map(item=>item.expiresAt));
      clearTimeout(historyTimer);
      if (Number.isFinite(next)) {
        historyTimer = setTimeout(()=>{
          if (panel !== view) return;
          if (view.selected) {
            backToHistory(view);
            return;
          }
          const earliest = Math.min(...view.list.map(item=>item.expiresAt));
          view.list = view.list.filter(item=>item.expiresAt > earliest);
          render(true);
          refreshHistory(view);
        },Math.max(0,next-at));
      }
    } catch (error) {
      if (panel !== view || view.request !== request) return;
      if (error.code === 'historyExpired') {
        backToHistory(view);
        return;
      }
      view.error = '履歴を取得できませんでした。';
    }
    if (panel === view) render(true);
  }
  function backToHistory(view) {
    clearTimeout(historyTimer);
    view.selected = null;
    view.record = view.card = null;
    view.resultPlayer = null;
    view.error = '';
    view.list = null;
    render(true);
    refreshHistory(view);
  }

  const stopPeeking = holdButton(peekButton,held=>overlay.classList.toggle('peeking',held));
  const automatic = s=>clientGames.get(s?.game)?.autoPanel?.(s) ?? null;
  function topicKey(s,kind) {
    if (!clientGames.get(s?.game)?.panels?.[kind]?.topicPicker) return null;
    return JSON.stringify([s.game,s.scope,s.round.id,s.me,kind]);
  }
  function open(kind, data = {}) {
    clearTimeout(historyTimer);
    const s = getState(), r = s?.round;
    const previous = panel;
    panel = {kind,data,game:data.game ?? s?.game ?? null,scope:s?.scope,round:r?.id,version:r?.version,draftRevision:r?.draftRevision};
    tab = 0;
    problem = '';
    if (kind === 'roundHistory') {
      panel.historyVersion = s.historyVersion;
      panel.historyMinutes = s.common.historyMinutes;
      refreshHistory(panel);
    }
    render(true);
    if (panel && !overlay.hidden &&
        (previous?.kind !== kind || previous?.scope !== panel.scope)) playSound('open');
  }
  function close() {
    clearTimeout(historyTimer);
    const trigger = panel?.kind === 'releaseHistory' ? $(panel.data.trigger) : null;
    const soundedPanel = panel && panel.scope === getState()?.scope && !overlay.hidden;
    panel = null;
    problem = '';
    render(true);
    if (soundedPanel && overlay.hidden) playSound('close');
    if (trigger) (trigger.closest('[hidden]') ? $('brand-version') : trigger).focus({preventScroll:true});
  }
  function cancelSettingsReset(view) {
    if (view.reset.pending) return;
    delete view.reset;
    problem = '';
    render(true);
    dialog.querySelector('.settings-reset-button')?.focus({preventScroll:true});
  }
  async function confirmSettingsReset(view) {
    const reset = view.reset;
    if (panel !== view || !reset || reset.pending) return;
    const live = getState();
    if (!resetTargetIsCurrent(view,live)) {
      render();
      return;
    }
    reset.pending = true;
    problem = '';
    render(true);
    const accepted = await send(resetSettingsActions[view.kind].type,reset.target);
    if (panel !== view || view.reset !== reset) return;
    reset.pending = false;
    if (accepted) delete view.reset;
    else problem ||= '設定を初期化できませんでした。もう一度お試しください。';
    render(true);
    dialog.querySelector(accepted ? '.settings-reset-button' : '.settings-reset-confirm button:last-child')
      ?.focus({preventScroll:true});
  }
  function error(message) {
    problem = message;
    const line = $('dialog-error');
    if (line) line.textContent = message;
    return !overlay.hidden;
  }
  function render(force = false) {
    const s = getState(), r = s?.round;
    if (panel && panel.kind !== 'releaseHistory' && (!s ||
        (panel.scope !== s.scope && !readingPanels.includes(panel.kind)))) {
      clearTimeout(historyTimer);
      panel = null;
    }
    if (['player','confirmPlayer'].includes(panel?.kind) &&
        (s.host !== s.me || !s.players.some(p=>p.id === panel.data.id))) panel = null;
    const releasesOpen = panel?.kind === 'releaseHistory';
    const valid = clientGames.get(panel?.game)?.panels?.[panel?.kind]?.valid;
    if (valid && !valid(panel,r)) panel = null;
    if (panel && !readingPanels.includes(panel.kind) && !stablePanels.includes(panel.kind) && !clientGames.get(panel.game)?.panels?.[panel.kind]?.stable &&
        (panel.round!==r?.id || panel.version!==r?.version)) panel = null;
    if (panel?.kind === 'roundHistory' && (panel.historyVersion !== s.historyVersion || panel.historyMinutes !== s.common.historyMinutes)) {
      panel.historyVersion = s.historyVersion;
      panel.historyMinutes = s.common.historyMinutes;
      refreshHistory(panel);
    }
    if (panel?.reset && !resetTargetIsCurrent(panel,s)) {
      delete panel.reset;
      problem = '画面またはホストが変わりました。最新の設定を確認してください。';
      force = true;
    }
    const auto = automatic(s);
    const topic = topicKey(s,auto?.kind);
    if (topicEditor && topicEditor.key !== topic) topicEditor = null;
    const active = panel ?? auto;
    const kind = active?.kind;
    const registration = clientGames.get(active?.game ?? s?.game);
    const gamePanel = registration?.panels?.[kind];
    const canReset = active && canResetSettings(active,s);
    const confirmingReset = Boolean(active?.reset);
    const peekCard = gamePanel?.peek?.(s,r);
    if (!peekCard || peekButton.dataset.card !== peekCard) stopPeeking();
    peekButton.dataset.card = peekCard ?? '';
    peekButton.hidden = !peekCard;
    overlay.classList.toggle('has-peek',Boolean(peekCard));
    const historyOpen = kind === 'roundHistory';
    const choosingGame = kind === 'gameList';
    const gameListOpen = choosingGame || kind === 'ruleList';
    // Retain the same input elements through sync and candidate changes.
    const pickingTopic = Boolean(topic && active === auto);
    const key = pickingTopic ? topic : readingPanels.includes(kind) ? JSON.stringify([kind,active.game,active.data])
      : JSON.stringify([kind,active?.data,r?.id,
      stablePanels.includes(kind) || gamePanel?.stable ? null : r?.version,gamePanel?.draftKey?.(active,r),
      kind==='settings'?[s?.host,s?.playing,r?.phase,registration?.settingsView?.key?.(s),registration?.settings?.read(s)]:null,
      ['menu','playerManagement','player','confirmPlayer'].includes(kind)?[s?.host,s?.players,s?.playing]:null,
      gamePanel?.key?.(r),
      kind==='gameList'?[s?.selectedGame,s?.host]:null,
      kind==='commonSettings'?[s?.common,s?.host,s?.playing]:null]);
    if (key===lastKey && (!force || pickingTopic)) {
      if (pickingTopic) topicEditor.picker.updateCandidate(r.candidate);
      return;
    }
    const gameListScroll = !force && choosingGame ? dialog.querySelector('.dialog-body')?.scrollTop ?? 0 : 0;
    const oldInput = dialog.querySelector('input[type=text]');
    const preserve = oldInput && oldInput.dataset.key === (gamePanel?.draftKey?.(active,r) ?? String(r?.id));
    const draft = preserve ? oldInput.value : '';
    const focused = preserve && oldInput===document.activeElement;
    if (preserve) drafts.set(oldInput.dataset.key,draft);
    lastKey = key;
    overlay.hidden = !active;
    historyBoard.disconnect();
    dialog.classList.toggle('history-dialog',historyOpen);
    dialog.classList.toggle('history-detail',historyOpen && Boolean(active.selected));
    dialog.classList.toggle('release-dialog',releasesOpen);
    dialog.classList.toggle('rules-dialog',kind==='rules');
    dialog.classList.toggle('game-list-dialog',gameListOpen);
    dialog.classList.toggle('topic-picker-dialog',pickingTopic);
    dialog.classList.toggle('settings-reset-dialog',canReset && !confirmingReset);
    dialog.replaceChildren();
    if (!active) return;
    if (!canReset && !resetSettingsActions[kind]) problem = '';
    const recordPanel = active.record && clientGames.get(active.record.gameId)?.historyPanel?.(active.record,active.card);
    const titles = {
      releaseHistory:'アップデート情報',settings:'ゲーム設定',rules:active.data?.fromList ? GAMES[active.game].title+'の遊び方' : '遊び方',
      ruleList:'ゲームルール',menu:'ルームメニュー',roundHistory:recordPanel?.title ?? (active.record?'履歴の結果':'対戦履歴'),
      resetHistory:'履歴をリセット',end:'ゲームを途中終了',leave:'ルームから退出',
      player:'プレイヤー操作',confirmPlayer:active.data?.operation==='kick'?'キックの確認':'ホスト譲渡の確認',
      playerManagement:'プレイヤー管理',commonSettings:'共通設定',gameList:'ゲーム一覧',lobby:'ロビーに戻る',
    };
    const head = el('div','modal-head');
    const panelTitle = typeof gamePanel?.title === 'function' ? gamePanel.title(r) : gamePanel?.title;
    const title = el('h2','',confirmingReset ? '設定を初期化' : panelTitle ?? (pickingTopic ? 'お題を決める' : titles[kind]));
    title.id = 'dialog-title';
    head.append(title);
    if (historyOpen && active.selected) {
      if (recordPanel) head.append(button(recordPanel.backLabel,()=>{
        active.card = null;
        render(true);
      }));
      else head.append(button('一覧に戻る',()=>backToHistory(active)));
    }
    if (kind==='rules' && active.data.fromList) {
      head.append(button('一覧に戻る',()=>open('ruleList')));
    }
    if (panel) {
      const x = button('×',confirmingReset ? ()=>cancelSettingsReset(active) : close,'icon-button');
      x.disabled = Boolean(active.reset?.pending);
      x.setAttribute('aria-label','閉じる');
      head.append(x);
    }
    dialog.append(head);
    const body = el('div','dialog-body');
    body.dataset.keyboardContent = '';
    const alert = el('p','error',problem);
    alert.id = 'dialog-error';
    alert.setAttribute('role','alert');
    dialog.append(body,alert);
    const selectTab = index=>{tab=index;render(true);};
    const act = (type, fields = {}) => send(type,fields,r);
    const done = async (type,fields = {}) => {if (await act(type,fields)) close();};
    const actions = (...buttons) => {
      const line = el('div','action-row');
      line.append(...buttons);
      body.append(line);
    };
    const text = (value,cls = 'dialog-copy') => body.append(el('p',cls,value));
    if (confirmingReset) {
      body.classList.add('settings-reset-confirm');
      body.setAttribute('aria-busy',String(active.reset.pending));
      text(resetSettingsActions[kind].message);
      const cancel = button('キャンセル',()=>cancelSettingsReset(active));
      const confirm = button('初期化',()=>confirmSettingsReset(active),'control danger');
      cancel.disabled = confirm.disabled = active.reset.pending;
      actions(cancel,confirm);
      if (!active.reset.pending) cancel.focus({preventScroll:true});
    } else if (releasesOpen) {
      releaseHistory(body,active.game);
      head.querySelector('button').focus({preventScroll:true});
    } else if (gameListOpen) {
      body.tabIndex = 0;
      const grid = el('div','game-list');
      for (const id of GAME_IDS) {
        const control = button('',()=>choosingGame ? done('browse',{choice:id}) :
          open('rules',{game:id,fromList:true}),'control game-card');
        control.append(...gameCard(id));
        if (choosingGame) {
          control.setAttribute('aria-pressed',String(id===s.selectedGame));
          control.disabled = s.host!==s.me;
        }
        grid.append(control);
      }
      body.append(grid);
      if (gameListScroll) body.scrollTop = gameListScroll;
    } else if (kind==='commonSettings') {
      renderSettingRows(body,ROOM_SETTINGS,{
        group:'common',
        read:()=>{
          const state = getState();
          return {values:state.common,host:state.host === state.me,playing:state.playing};
        },
        send:patch=>act('commonSettings',Object.fromEntries(
          ROOM_SETTINGS.filter(field=>Object.hasOwn(patch,field.key))
            .map(field=>[field.wireKey ?? field.key,patch[field.key]]))),
      });
    } else if (kind==='roundHistory') {
      if (active.error) {
        text(active.error,'error');
        actions(button('再読み込み',()=>refreshHistory(active)));
      } else if (active.selected && recordPanel) {
        recordPanel.render(body);
      } else if (active.selected && active.record) {
        historyDetail(body,active.record,s.me,active.card,card=>{
          active.card = active.card?.id === card.id ? null : card;
          render(true);
          dialog.querySelector('.history-card')?.scrollIntoView({block:'nearest'});
          dialog.querySelector('.tile[aria-pressed=true]')?.focus({preventScroll:true});
        },active.resultPlayer,player=>{active.resultPlayer=player;render(true);});
        const board = body.querySelector('.history-board');
        if (board) historyBoard.observe(board);
      } else if (!active.selected && active.list?.length) {
        historyList(body,active.list,(id,scrollTop)=>{
          active.scrollTop = scrollTop;
          active.selected = id;
          active.error = '';
          clearTimeout(historyTimer);
          render(true);
          refreshHistory(active);
        },active.scrollTop ?? 0);
      } else {
        text(!active.selected && active.list ? '保存されている対戦履歴はありません。' : '履歴を読み込み中…');
      }
    } else if (kind==='resetHistory') {
      const lobbyMessage = [...clientGames.values()].find(game=>game.historyReset?.lobbyMessage)?.historyReset.lobbyMessage;
      text(registration?.historyReset?.message ?? (s.game
        ? '選択中のゲームの履歴をすべて削除しますか？' : lobbyMessage ?? 'すべての対戦履歴を消去しますか？'));
      actions(button('キャンセル',()=>open('menu')),
        button('すべて削除',async()=>{
          if (await act('resetHistory')) open('roundHistory');
        },'control danger'));
    } else if (kind==='end' || kind==='leave' || kind==='lobby') {
      text(registration?.confirmText?.(kind,s) ?? {
        end:'このラウンドを終了し、全員を設定画面に戻します。',
        lobby:'進行中の対戦を終了し、全員をロビーに戻します。',
        leave:'ルームから退出しますか？',
      }[kind]);
      actions(button('キャンセル',close),button({end:'途中終了',lobby:'ロビーに戻る',leave:'退出'}[kind],()=>done(kind),'primary'));
    } else if (pickingTopic) {
      if (!topicEditor) {
        const sendTopic = (type,fields) => {
          const live = getState();
          if (topicKey(live,automatic(live)?.kind) !== topic) return false;
          return send(type,fields,live.round);
        };
        const picker = createTopicPicker({
          ...gamePanel.topicPicker(sendTopic),candidate:r.candidate,clearError:()=>error(''),
        });
        topicEditor = {key:topic,picker};
      } else topicEditor.picker.updateCandidate(r.candidate);
      body.append(topicEditor.picker.root);
    } else if (gamePanel) {
      gamePanel.render({liveState:getState,serverNow,sendCurrent:send,body,s,r,kind,drafts,focused,draft,text,actions,close,active,act,done,open,render,tab,dialog,selectTab,error,isPeeking:()=>overlay.classList.contains('peeking')});
    } else if (kind==='settings' && registration?.settingsView) {
      const view = registration.settingsView;
      const tabsAllowed = !view.detailFromMenu || active.data.fromMenu && s.me === s.host;
      if (view.renderTabs) body.append(view.renderTabs(tab,selectTab));
      else if (view.tabs && tabsAllowed) {
        const tabs = el('div','action-row');
        view.tabs.forEach((label,index)=>tabs.append(button(label,()=>{tab=index;render(true);},index===tab?'selected control':'control')));
        body.append(tabs);
      }
      view.render(body,s,act,view.tabs && tabsAllowed ? tab : null,open,{tab,selectTab});
      if (!canReset && !view.noDone && s.host===s.me) body.append(button('決定',close,'primary settings-done'));
    } else if (kind==='settings' && registration?.settings) {
      const registration = clientGames.get(s.game);
      const tabs = el('div','action-row');
      const groups = [...new Set(registration.settings.fields.map(field=>field.group))];
      const labels = {basic:'基本',detail:'詳細'};
      groups.forEach((group,index)=>tabs.append(button(labels[group],()=>{
        tab = index;
        render(true);
      },index===tab?'selected control':'control')));
      if (groups.length > 1) body.append(tabs);
      registeredSettings(body,registration,groups[tab],getState,act);
      if (!canReset && s.host===s.me) body.append(button('決定',close,'primary settings-done'));
    } else if (kind==='rules' && clientGames.get(active.game)?.rules) {
      const rules = el('dl','circle-settings');
      for (const [name,description] of clientGames.get(active.game).rules) {
        rules.append(el('dt','',name),el('dd','',description));
      }
      body.append(rules);
    } else if (kind==='rules' && registration?.renderRules) {
      registration.renderRules(body,tab,index=>{tab=index;render(true);});
    } else if (kind==='menu') {
      text('参加名  '+s.me);
      const menu = el('div','member-grid menu-grid');
      const items = [
        ['♟ プレイヤー管理','playerManagement'],['▤ 対戦履歴','roundHistory'],
        ['↻ アップデート情報','releaseHistory'],['⚙ 共通設定','commonSettings'],['↪ 退出','leave'],
      ];
      items.unshift(['? ゲームルール',s.game?'rules':'ruleList']);
      if (s.game) items.splice(1,0,['⚙ ゲーム設定','settings']);
      items.push(...(registration?.menu?.(s) ?? []));
      for (const [name,view] of items) menu.append(button(name,()=>open(view,{fromMenu:view === 'settings'})));
      if (s.host===s.me) {
        if (canOpenInputTest(s)) menu.append(button('入力テスト',()=>{
          if (!canOpenInputTest(getState())) return;
          close();
          openInputTest();
        }));
        if (!s.playing || registration?.historyReset?.duringPlay !== false) menu.append(button('▤ 履歴をリセット',()=>open('resetHistory')));
        if (s.playing) menu.append(button('■ ゲーム途中終了',()=>open('end')));
        if (s.game) menu.append(button('⌂ ロビーに戻る',()=>s.playing?open('lobby'):done('lobby')));
      }
      body.append(menu);
    } else if (kind==='playerManagement') {
      const players = el('div','member-grid player-management-grid');
      const select = s.host === s.me ? id=>open('player',{id}) : null;
      for (const p of s.players) {
        players.append(playerDisplay(roomPlayer(p,s.host),{me:s.me,select,menu:true}));
      }
      body.append(players);
      if (s.host===s.me && !s.playing) body.append(button('プレイヤー順をシャッフル',()=>done('shuffle')));
    } else if (kind==='player' || kind==='confirmPlayer') {
      const target = s.players.find(p=>p.id === active.data.id);
      const {id,online,participation} = target;
      if (kind==='confirmPlayer') {
        const kick = active.data.operation === 'kick';
        text(kick ? id+'さんをルームから退出させますか？' : id+'さんにホストを譲渡しますか？');
        const confirm = button(kick?'キックする':'譲渡する',()=>done(active.data.operation,{player:id}),
          kick?'control danger':'primary');
        confirm.disabled = !kick && !online;
        if (confirm.disabled) text('切断中の参加者には譲渡できません。');
        actions(button('キャンセル',()=>open('player',{id})),confirm);
      } else {
        const avatar = playerDisplay(roomPlayer(target,s.host),{me:s.me});
        avatar.classList.add('managed-player');
        body.append(avatar);
        const controls = [];
        const confirm = operation=>open('confirmPlayer',{id,operation});
        if (id !== s.me) {
          if (online) controls.push(button('ホストを譲渡',()=>confirm('transfer')));
          controls.push(button('キック',()=>confirm('kick'),'control danger'));
        }
        if (id === s.me && s.host === s.me && !s.playing) {
          controls.push(button('プレイヤー順をシャッフル',()=>done('shuffle')));
        }
        if (!s.playing && s.players.length > 1) controls.push(button('入れ替え',()=>{
          close();
          swapPlayers(id);
        }));
        if (participation === 'spectator') controls.push(button('観戦者を解除',()=>done('participation',{player:id,spectating:false})));
        else if (!s.playing || participation === 'entrant') controls.push(button('観戦者にする',()=>done('participation',{player:id,spectating:true})));
        if (controls.length) actions(...controls);
      }
    }

    if (canReset && !confirmingReset) {
      const footer = el('div','settings-reset-actions');
      footer.append(button('設定を初期化',()=>{
        const live = getState();
        if (panel !== active || !canResetSettings(active,live)) return;
        active.reset = {target:resetTarget(live),pending:false};
        problem = '';
        render(true);
      },'control settings-reset-button'),button('決定',close,'primary settings-done'));
      dialog.insertBefore(footer,alert);
    }
  }
  const drafts = new Map();
  document.addEventListener('keydown',e=>{
    if (e.key==='Escape' && panel) {
      if (panel.reset) cancelSettingsReset(panel);
      else close();
    }
    if (e.key==='Tab' && !overlay.hidden) {
      const focusable = [...dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex="0"]')];
      if (panel?.kind !== 'releaseHistory' && !panel?.reset) {
        if (!peekButton.hidden) focusable.push(peekButton);
        if (!$('nav').hidden) focusable.push(...$('nav').querySelectorAll('button'));
      }
      const index = focusable.indexOf(document.activeElement);
      if (index===-1 || (e.shiftKey ? index===0 : index===focusable.length-1)) {
        e.preventDefault();
        focusable[e.shiftKey?focusable.length-1:0]?.focus();
      }
    }
  });
  return {open,render,error,close};
}
