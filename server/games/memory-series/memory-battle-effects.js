import {MEMORY_TRAP} from '../../../shared/games/memory-series/memory-battle-rules.js';

export const memoryEffects = () => ({
  barriers:{}, extra:[], extraActive:false, hand:0, pair:[], selection:null, peek:null,
});

export function startMemoryChallenge(special,previous,id,newHand) {
  if (newHand) {
    // A new barrier survives the end of the grant hand and expires at the next own hand end.
    if (special.barriers[previous] === 1) delete special.barriers[previous];
    else if (special.barriers[previous] === 2) special.barriers[previous] = 1;
    special.hand++;
  }
  special.extraActive = special.extra.includes(id);
  special.extra = special.extra.filter(player=>player !== id);
}

export function blockMemoryDamage(special,id,damage) {
  if (damage <= 0 || !Object.hasOwn(special.barriers,id)) return false;
  delete special.barriers[id];
  return true;
}

export function clearMemoryPowers(special,id) {
  delete special.barriers[id];
  special.extra = special.extra.filter(player=>player !== id);
}

export function placeMemoryTrap(board,index) {
  board[index] = MEMORY_TRAP;
}

export function beginMemoryBonus(round,id,value) {
  switch (value) {
    case 30:
      Object.defineProperty(round.special.barriers,id,{value:2,enumerable:true,writable:true,configurable:true});
      break;
    case 40:
      round.hp[id] = Math.min(round.settings.hp,round.hp[id]+40);
      break;
    case 60:
      round.special.extra.push(id);
      break;
    case 80: {
      const replaced = round.board.flatMap((card,index)=>card === MEMORY_TRAP ? [index] : []);
      round.open.push(...replaced);
      return {value,replaced};
    }
    case 90:
      break;
    default:
      round.special.selection = {value,first:null};
      return null;
  }
  return {value};
}

export function chooseMemoryBonus(round,index) {
  const selection = round.special.selection;
  const {value,first} = selection;
  if (value === 50 && first === null) {
    selection.first = index;
    return null;
  }

  const card = round.board[index];
  round.special.selection = null;
  switch (value) {
    case 10:
      round.special.peek = {index,card};
      break;
    case 20:
      round.open.push(index);
      return {value,replaced:[index]};
    case 50:
      [round.board[first],round.board[index]] = [card,round.board[first]];
      break;
    case 70:
      placeMemoryTrap(round.board,index);
      break;
    case 100:
      round.open.push(index);
      return {value,specialWin:card === 100};
  }
  return {value};
}

export function shuffleMemoryBoard(board,random) {
  for (let i=board.length-1;i>0;i--) {
    const j = Math.floor(random()*(i+1));
    [board[i],board[j]] = [board[j],board[i]];
  }
}

export function memoryBonusView(round,id,current) {
  const {special} = round;
  const own = id === current;
  return {
    hand:special.hand,
    pair:special.pair,
    barriers:Object.keys(special.barriers),
    extra:special.extraActive ? [...special.extra,current] : special.extra,
    bonus:special.selection && {
      value:special.selection.value,
      ...(own && special.selection.first !== null ? {first:special.selection.first} : {}),
    },
    ...(own && special.peek ? {peek:special.peek} : {}),
    ...(round.specialWin ? {specialWin:true} : {}),
  };
}
