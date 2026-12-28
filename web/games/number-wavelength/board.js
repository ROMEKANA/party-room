import {button,el} from '../../core/dom.js';

const byNumber = (a,b)=>a.number - b.number;
const excluded = card=>card.status === 'unanswered' || card.status === 'departed';
const captions = {unanswered:'未回答',departed:'退出'};

export function cardGroups(round,me) {
  const byId = new Map(round.cards.map(card=>[card.id,card]));
  const played = round.revealed.map(id=>byId.get(id));
  const remaining = round.cards.filter(card=>card.status !== 'revealed');
  if (round.phase === 'result') {
    return {played:played.concat(remaining.filter(excluded)),left:remaining.filter(card=>!excluded(card))};
  }
  return {played,others:remaining.filter(card=>card.owner !== me),
    own:remaining.filter(card=>card.owner === me).sort(byNumber)};
}

export function makeCard(card,mode,{showOwner = true,select,animate = false,result = false} = {}) {
  const content = captions[card.status] ?? (mode === 'topic' ? card.answer : null);
  const value = card.number ?? '?';
  const name = showOwner && card.owner;
  const node = select ? button('',select,'wavelength-card') : el('div','wavelength-card');
  node.dataset.cardId = card.id;
  node.classList.toggle('wavelength-red',excluded(card) || card.mistake);
  node.classList.toggle('wavelength-enter',animate);
  node.append(el('strong','wavelength-number',value));
  if (content != null) node.append(el('span','wavelength-answer',content));
  const archivedAnswer = result && captions[card.status] && card.answer;
  if (archivedAnswer) node.append(el('span','wavelength-answer',archivedAnswer));
  if (name) node.append(el('small','wavelength-owner',name));
  const label = [value,content,archivedAnswer,name,card.mistake ? '順序ミス' : null].filter(Boolean).join('、');
  node.title = label;
  if (select) node.setAttribute('aria-label','公開するカード '+label);
  return node;
}

function area(label,kind,cards) {
  const section = el('section','wavelength-area wavelength-'+kind);
  const grid = el('div','wavelength-grid');
  grid.append(...cards);
  if (cards.length) {
    grid.tabIndex = 0;
    grid.setAttribute('aria-label',label);
  }
  section.append(el('h3','',label),grid);
  return {section,grid};
}

function chooseSize(width,height,counts) {
  const gap = 4;
  const minWidth = 47;
  let best = {columns:1,width:54,height:48,score:0};
  const maxCols = Math.max(1,Math.min(8,Math.floor((width + gap) / (minWidth + gap))));
  const first = Math.min(maxCols,Math.max(1,Math.ceil(width / 110)));
  for (let columns = first; columns <= maxCols; columns++) {
    const rows = counts.reduce((sum,count)=>sum + Math.ceil(count / columns),0);
    const cardWidth = Math.min(105,Math.floor((width - gap * (columns - 1)) / columns));
    const available = Math.floor((height - gap * Math.max(0,rows - 1)) / Math.max(1,rows));
    const cardHeight = Math.max(44,Math.min(cardWidth,available));
    const score = Math.min(cardWidth,available) + cardWidth / 8;
    if (columns === first || score > best.score) best = {columns,width:cardWidth,height:cardHeight,score};
  }
  return best;
}

function fitBoard(board,areas) {
  const width = board.clientWidth;
  if (!width || !board.clientHeight) return;
  const playable = areas.filter(item=>item.kind !== 'own');
  const own = areas.find(item=>item.kind === 'own');
  const headings = areas.reduce((sum,item)=>sum + item.section.firstChild.offsetHeight + 5,0);
  const available = board.clientHeight - headings - 5 * (areas.length - 1);
  const ownHeight = own ? (own.count ? Math.min(96,Math.max(54,Math.floor(available / 4))) : 19) : 0;
  const layout = chooseSize(width,available - ownHeight,playable.map(item=>item.count));
  for (const {grid,kind,count} of areas) {
    const personal = kind === 'own';
    const columns = personal ? Math.max(1,count) : layout.columns;
    const maxWidth = personal ? Math.min(118,Math.floor((width - 4 * (columns - 1)) / columns)) : layout.width;
    grid.style.setProperty('--columns',columns);
    grid.style.setProperty('--card-width',maxWidth+'px');
    grid.style.setProperty('--card-height',(personal ? ownHeight : layout.height)+'px');
    grid.style.maxHeight = '';
  }
  const wanted = areas.map(item=>item.grid.scrollHeight);
  let space = Math.max(0,available);
  const needs = [...wanted];
  // Give the hand its full height where possible. Share the remaining space
  // between board sections by the height of their actual wrapped contents.
  if (own) {
    const index = areas.indexOf(own);
    const height = Math.min(wanted[index],Math.max(54,space - playable.length * 28));
    own.grid.style.maxHeight = height+'px';
    space = Math.max(0,space - height);
    needs[index] = 0;
  }
  const small = playable.filter(item=>!item.count);
  for (const item of small) {
    const index = areas.indexOf(item);
    item.grid.style.maxHeight = needs[index]+'px';
    space = Math.max(0,space - needs[index]);
    needs[index] = 0;
  }
  const total = needs.reduce((sum,height)=>sum + height,0);
  for (const item of playable.filter(item=>item.count)) {
    const height = wanted[areas.indexOf(item)];
    item.grid.style.maxHeight = Math.min(height,Math.max(24,Math.floor(space * height / total)))+'px';
  }
}

export function createBoard(board) {
  let areas = [];
  const observer = new ResizeObserver(()=>fitBoard(board,areas));
  observer.observe(board);
  return {
    dispose:()=>observer.disconnect(),
    render(round,me,{select,animate} = {}) {
      const focused = board.contains(document.activeElement) ? document.activeElement.dataset.cardId : undefined;
      const scroll = Object.fromEntries(areas.map(item=>[item.kind,item.grid.scrollTop]));
      const {mode,phase} = round;
      const result = phase === 'result';
      const groups = cardGroups(round,me);
      areas = [];
      function add(kind,label,items,options) {
        const nodes = items.map(card=>makeCard(card,mode,{...options,result,animate:card.id === animate,
          select:select && kind === 'own' && card.status === 'held' ? ()=>select(card) : undefined}));
        const item = area(label,kind,nodes);
        if (!nodes.length) item.grid.append(el('p','wavelength-empty',kind === 'own' ? 'ほかのカードの公開を待っています' : 'なし'));
        areas.push({...item,kind,count:items.length});
      }
      add('played',result ? '公開されたカード '+round.revealed.length+'/'+round.total+'枚' :
        '公開済み '+round.revealed.length+'/'+round.total+'枚',groups.played);
      if (result) {
        if (groups.left.length) add('left','未公開のまま終了',groups.left);
      } else {
        add('others','他のプレイヤーの未公開カード',groups.others);
        if (me !== null) add('own','自分の未公開カード',groups.own,{showOwner:false});
      }
      board.replaceChildren(...areas.map(item=>item.section));
      fitBoard(board,areas);
      for (const item of areas) item.grid.scrollTop = scroll[item.kind] ?? 0;
      if (animate && !scroll.played) {
        const item = areas[0];
        const target = item.grid.lastElementChild;
        if (target && target.offsetTop >= item.grid.clientHeight) item.grid.scrollTop = item.grid.scrollHeight;
      }
      if (focused) [...board.querySelectorAll('button')].find(node=>node.dataset.cardId === focused)?.focus({preventScroll:true});
    },
    setOpen(open) {
      for (const card of board.querySelectorAll('button.wavelength-card')) {
        card.setAttribute('aria-disabled',String(!open));
      }
    },
  };
}

export function historyBoard(round) {
  const root = el('div','wavelength-history-board');
  const groups = cardGroups({...round,phase:'result'},null);
  root.append(area('公開されたカード '+round.revealed.length+'/'+round.cards.length+'枚','played',
    groups.played.map(card=>makeCard(card,round.mode,{result:true}))).section);
  if (groups.left.length) root.append(area('未公開のまま終了','left',
    groups.left.map(card=>makeCard(card,round.mode,{result:true}))).section);
  return root;
}
