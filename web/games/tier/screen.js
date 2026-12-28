import {COLORS} from './config.js';
import {MODES} from '../../../shared/games/tier/settings.js';
import {$,button,el} from '../../core/dom.js';
import {board,fit,progress,resultSummary,showLife,showProgress} from './board.js';
import {consensusBoard,consensusCount,consensusOutcome} from './consensus.js';
import {placementProblem,remainingCards} from './placement.js';

export function tierUI({getState,send,panel,notice} = {}) {
  let lastScreen = '', resultRound, resultPlayer, ownBoardRound, ownCardsHidden = false;
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(()=>fit()) : null;
  observer?.observe($('board'));
  function renderBoard(s) {
    const r = s.round;
    const watching = s.players.find(p=>p.id===s.me)?.spectator;
    if (ownBoardRound !== r?.id) {
      ownBoardRound = r?.id;
      ownCardsHidden = false;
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
        const live = getState().round;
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
  }
  function tierResultPicker(root,round) {
    const index = round.players.findIndex(player=>player.id===resultPlayer);
    const choose = (id,focusIndex)=>{
      resultPlayer = id;
      renderBoard(getState());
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
        renderBoard(getState());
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

  return {renderBoard,dispose:()=>observer?.disconnect()};
}
