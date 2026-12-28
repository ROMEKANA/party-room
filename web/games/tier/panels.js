import {formatSetting,settingChoices} from '../../../shared/core/settings.js';
import {button,el} from '../../core/dom.js';
import {cardDescription} from './board.js';
import {COLORS,hasParent,rightNeighbor} from './config.js';
import {DEFAULTS,MODES,TIER_SETTING_BY_KEY} from '../../../shared/games/tier/settings.js';
import {consensusDetail} from './consensus.js';
import {readStorage,writeStorage} from '../../storage.js';
import {trackComposition} from '../../text-input.js';

const turnStorageKey = 'tier-studio-acknowledged-turn';

export function automatic(s) {
  const r = s.round;
  if (!r) return null;
  if (r.phase==='topic' && r.setter===s.me) return {kind:'topic'};
  if (r.input) {
    const turn = JSON.stringify([r.id,r.input.id,s.me]);
    if (r.confirmTurn && readStorage('sessionStorage',turnStorageKey)!==turn) return {kind:'confirmTurn',data:{turn}};
    return {kind:'input'};
  }
  if (r.vote) return {kind:'vote'};
  return null;
}

function ownCards(body,r,open) {
      if (!r.ownCards?.length) return;
      const list = el('div','own-cards consensus-scroll');
      for (const card of r.ownCards) list.append(button(card.answer+'  '+card.word,()=>open('editWord',{card})));
      body.append(list);
}

function renderPanel({body,s,r,kind,active,act,actions,text,topicAct,drafts,focused,draft,open,close,render,done,tab,selectTab,dialog,actionRow,error,isPeeking}) {
  if (kind==='confirmTurn') {
      const ok = button('OK',()=>{
        writeStorage('sessionStorage',turnStorageKey,active.data.turn);
        render(true);
        dialog.querySelector('input')?.focus({preventScroll:true});
      },'primary');
      body.append(ok);
      ok.focus({preventScroll:true});
    } else if (kind==='ownCards') {
      ownCards(body,r,open);
    } else if (kind==='input' || kind==='topic' || kind==='editWord') {
      const isTopic = kind==='topic', editing = kind==='editWord';
      const edited = active.data?.card;
      const input = el('input');
      input.type = 'text';
      input.maxLength = 120;
      input.dataset.key = String(edited?.id ?? r.input?.id ?? r.id);
      input.value = drafts.get(input.dataset.key) ?? edited?.word ?? '';
      input.autocomplete = 'off';
      input.setAttribute('aria-label',isTopic?'自分で入力':'単語');
      if (isTopic) {
        const random = el('section','topic-random');
        const candidate = el('p','dialog-word',r.candidate);
        candidate.dataset.topicCandidate = '';
        random.append(el('h3','topic-label','用意されたお題から'),candidate,
          actionRow(button('引き直す',()=>topicAct('reroll')),
            button('このお題で確定',()=>topicAct('topic',{source:'random'}),'primary')));
        body.append(random);
      } else {
        text(r.topic);
        text((r.mode===4?'指定Tier  ':'あなたの秘密Tier  ')+(edited?.answer ?? r.input.tier),'secret-tier');
      }
      const form = el('form','input-form'+(isTopic?' topic-custom':''));
      const submit = el('button','primary',isTopic?'入力したお題で確定':editing?'修正する':'提出');
      const validate = () => {submit.disabled = !input.value.trim() || [...input.value.trim()].length>60;};
      const composition = trackComposition(input,validate);
      form.dataset.keyboardGroup = '';
      input.dataset.keyboardField = '';
      submit.dataset.keyboardSubmit = '';
      validate();
      input.oninput = () => {
        drafts.set(input.dataset.key,input.value);
        validate();
        error('');
      };
      form.onsubmit = async event => {
        event.preventDefault();
        if (composition.blocksSubmit() || submit.disabled || isPeeking()) return;
        const word = input.value;
        const ok = await (isTopic ? topicAct('topic',{source:'custom',word}) :
          act(editing?'editWord':'word',{card:edited?.id ?? r.input.id,word}));
        if (ok) {
          drafts.delete(input.dataset.key);
          if (editing) close();
        }
      };
      if (isTopic) form.append(el('h3','topic-label','自分で入力'));
      form.append(input,submit);
      body.append(form);
      if (kind==='input' && r.mode===4) ownCards(body,r,open);
      if (focused) input.focus({preventScroll:true});
    } else if (kind==='vote') {
      text('「'+r.current.word+'」 → '+r.proposal.tier,'dialog-word');
      text('Goodが過半数で可決');
      actions(button('👍 Good',()=>act('vote',{proposal:r.proposal.id,choice:'good'}),'vote good'),
        button('👎 Bad',()=>act('vote',{proposal:r.proposal.id,choice:'bad'}),'vote bad'));

    } else if (kind==='preview' || kind==='move') {
      const c = active.data.card;
      if (r?.mode===4 && r.phase==='result') {
        const detail = el('div','dialog-body consensus-scroll');
        consensusDetail(detail,r,c);
        body.append(detail);
      } else {
        text(c.word,'dialog-word');
        const description = cardDescription(c);
        if (description) text(description);
      }
      if (kind==='move') {
        const choices = el('div','placement-dialog-choices');
        choices.style.setProperty('--tier-count',s.tiers.length);
        for (const tier of s.tiers) {
          const choice = button(tier,()=>done('place',{card:c.id,tier}),'choice');
          choice.style.setProperty('--tier',COLORS[tier]);
          choice.setAttribute('aria-label',tier+'に移動');
          choice.disabled = tier===c.placed;
          choices.append(choice);
        }
        body.append(choices);
      }
      actions(button('閉じる',close,'primary'));
    } else if (kind==='history') {
      const miss = r.history[tab];
      text(miss.word,'dialog-word');
      text('提案 '+miss.tier+' ／ 正解 '+miss.answer);
      const prev = button('前へ',()=>{selectTab(tab-1);});
      const next = button('次へ',()=>{selectTab(tab+1);});
      prev.disabled = tab===0;
      next.disabled = tab===r.history.length-1;
      text((tab+1)+' / '+r.history.length);
      actions(prev,next);

  } else if (kind==='submit') {
    const consensus = r?.mode===4;
    text(consensus?'このTier表で確定しますか？ 確定後は変更できません。':'現在のTier表で回答を提出しますか？');
    actions(button('キャンセル',close),button(consensus?'確定':'回答を提出',()=>done(kind),'primary'));
    } else if (kind==='judge') {
      text(r.topic,'dialog-word');
      text('親の口頭回答を聞いてから判定してください。');
      actions(button('不正解',()=>done('judge',{win:false})),button('正解',()=>done('judge',{win:true}),'primary'));
  }
}

const rowRevision = (panel,r)=>panel.draftRevision === r?.draftRevision;
const ownCardsKey = r=>r?.mode===4 ? r.ownCards : null;
const draftKey = (active,r)=>String(active?.data?.card?.id ?? r?.input?.id ?? r?.id);
export const tierPanels = {
  input:{title:'単語を提出',render:renderPanel,key:ownCardsKey,draftKey,
    peek:(s,r)=>r.mode!==4 && (s.settings.peekBoardWhileTyping ?? DEFAULTS.peekBoardWhileTyping) ? r.input.id : null},
  topic:{title:'お題を決める',render:renderPanel,preserveTopic:true,draftKey},
  editWord:{title:'投稿を修正',render:renderPanel,draftKey},
  confirmTurn:{title:'あなたの番です',render:renderPanel},
  ownCards:{title:'自分の投稿',render:renderPanel,key:ownCardsKey},
  vote:{title:'配置に投票',render:renderPanel},
  preview:{title:'カード詳細',render:renderPanel},
  move:{title:'カード詳細',render:renderPanel,valid:rowRevision},
  history:{title:'誤答の詳細',render:renderPanel},
  submit:{title:r=>r?.mode===4?'最終確定':'回答を提出',render:renderPanel,valid:rowRevision},
  judge:{title:'お題の回答を判定',render:renderPanel},
};

export function tierHistoryPanel(record,card) {
  if (!card || record.mode!==4) return null;
  return {title:'カード詳細',backLabel:'Tier表に戻る',render(body) {
    const detail = el('div','dialog-body consensus-scroll');
    consensusDetail(detail,record,card);
    body.append(detail);
  }};
}

export function tierRules(body,tab,select) {
      const pages = [
        ['共通','上のTierほどお題に強く当てはまります。秘密のTierやお題は口頭で明かさず、選んだ理由は話して構いません。'],
        [MODES[1],'手番の人が秘密Tierに沿って単語を出し、他の人が配置を提案します。Goodが過半数で可決され、配置が合っているか判定します。間違えるとライフが減ります。得点ONの場合、可決されて正解すると、記入者にGoodの数だけ、Goodを押した人にそれぞれ1点が入ります。否決・不正解で点は変わりません。得点はラウンド終了時に表示されます。'],
        [MODES[2],'子がカードを提出し、親がTierを当てます。置いたカードをタップすると再配置できます。提出するにはすべてのTierに1枚以上必要です。正答率モードは1回ごとの提出で目標正答率を、完全モードは全問正解を目指します。どちらも条件に届かない提出ごとにライフが1つ減り、残っていれば再挑戦できます。'],
        [MODES[3],'子が提出するたびに正解Tierへカードが加わります。親は完成した表を見て口頭で回答し、お題の担当者が判定します。'],
        [MODES[4],'全員が指定Tierに沿ってカードを投稿し、同じカードを使って各自でTier表を作ります。すべてのTierに1枚以上置いて確定します。全員がすべてのカードを同じTierに置くとクリアです。投稿時の指定Tierや同じTier内の並び順は判定に使いません。'],
      ];
      const tabs = el('div','action-row rule-tabs');
      tabs.append(...pages.map(([name],i)=>button(name,()=>{select(i);},i===tab?'selected control':'control')));
      body.append(tabs);
      body.append(el('p','dialog-copy',pages[tab][1]));
}

export function tierSettings(body,s,tab,onTab,change,resetHistory) {
  const editable = s.host===s.me && !s.playing;
  const st = s.playing && s.tierRoundSettings ? s.tierRoundSettings : s.settings;
  if (onTab) {
    const tabs = el('div','action-row');
    ['基本','モード','詳細'].forEach((name,i)=>tabs.append(button(name,()=>onTab(i),i===tab?'selected control':'control')));
    body.append(tabs,el('p','dialog-copy',editable?'ホストが変更できます。':s.playing?'進行中のため閲覧のみ。':'ホストが変更できます。'));
  } else body.append(el('h2','setup-heading',tab===0?'基本設定':'モード設定'));
  const ids = s.players.filter(p=>!p.spectator).map(p=>p.id);
  const setOptions = (input,options,selected) => {
    input.replaceChildren();
    options.forEach((option,i)=>{
      const [value,caption] = Array.isArray(option)?option:[option,option];
      const node = el('option','',caption);
      node.value = i;
      node.selected = Object.is(selected,value);
      input.append(node);
    });
  };
  const select = (key,{title,options,available=true,onPending} = {}) => {
    const field = TIER_SETTING_BY_KEY[key];
    title ??= field.label;
    options ??= settingChoices(field,{ids}).map(value=>[value,formatSetting(field,value)]);
    const label = el('label','setting-row',title), input = el('select');
    setOptions(input,options,st[key] ?? null);
    input.disabled = !editable || !available;
    label.classList.toggle('unavailable',!available);
    input.onchange = async () => {
      const option = options[input.selectedIndex];
      input.disabled = true;
      const value = Array.isArray(option) ? option[0] : option;
      onPending?.(value,true);
      const ok = await change({[key]:value});
      if (!ok && input.isConnected) {
        input.selectedIndex = options.findIndex(o=>Object.is(Array.isArray(o)?o[0]:o,st[key] ?? null));
        input.disabled = !editable || !available;
        onPending?.(st[key] ?? null,false);
      }
    };
    label.append(input);
    body.append(label);
    return input;
  };
  if (tab===0) {
    select('mode');
    select('difficulty');
    select('cardsPerPlayer');
  } else if (tab===1) {
    if (st.mode===1) {
      select('mode1Lives');
      select('mode1Scoring');
      select('mode1ConfirmTurn');
      select('mode1Wrong');
    }
    if (!hasParent(st.mode)) {
      select('nominatedMode1Setter');
      if (st.mode===4) select('mode4ShowAuthors');
    } else {
      if (st.mode===2) {
        select('mode2Rule');
        if (st.mode2Rule==='accuracy') select('mode2Target');
        select('mode2Attempts',st.mode2Rule==='accuracy' ? {} : {title:'回答提出上限'});
      } else body.append(el('p','dialog-copy','ライフは1回です。'));
      select(st.mode===2?'mode2ShowAuthors':'mode3ShowAuthors');
      const parentOptions = setter => setter && ids.length > 1
        ? ids.filter(id=>id!==setter).map(id=>[id,id]) : [[null,'']];
      const setter = ids.includes(st.nominatedSetter) ? st.nominatedSetter : null;
      select('nominatedSetter',{onPending:(next,pending)=>{
        setOptions(parent,parentOptions(next),pending ? rightNeighbor(ids,next) : st.nominatedParent);
        const available = Boolean(next && ids.length > 1);
        parent.disabled = pending || !editable || !available;
        parent.parentElement.classList.toggle('unavailable',!available);
      }});
      const parent = select('nominatedParent',{options:parentOptions(setter),available:Boolean(setter && ids.length > 1)});
    }
    if (st.mode!==4) select('peekBoardWhileTyping');
  } else {
    select('randomMode');
    body.append(el('p','dialog-copy','どの方法でも、すべてのランクに必ず1枚以上入ります。'));
    const methods = el('dl','draw-help');
    for (const [method,meaning] of [
      ['完全ランダム','残りを各ランクに同じ確率で割り振ります。'],
      ['できるだけ均等','ランクごとの枚数の差を1枚以内にします。'],
      ['真ん中多め','残りは中央に近いランクほど当たりやすくなります。'],
    ]) methods.append(el('dt','',method),el('dd','',meaning));
    body.append(methods);
    if (st.mode===1 && st.difficulty==='hard') {
      select('edgePrerequisites');
      body.append(el('p','dialog-copy','ONの場合、SSはSが、EはDが一度出てから登場します。配布枚数は変わりません。'));
    }
    if (resetHistory && s.host === s.me) body.append(button('履歴をリセット',resetHistory,'control danger'));
  }
}
