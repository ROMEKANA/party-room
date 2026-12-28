import {NUMBER_CLASH} from '../../../shared/games/number-clash/metadata.js';
import {NUMBER_FIELDS,NUMBER_SETTINGS_KEY} from '../../../shared/games/number-clash/settings.js';
import {el} from '../../core/dom.js';
import {numberClashUI,NUMBER_RULES,numberHistoryHandler} from './screen.js';

export const numberClash = {
  id:NUMBER_CLASH,
  create:numberClashUI,
  settings:{
    fields:NUMBER_FIELDS,
    read:state=>state.playing ? state.round.settings : state[NUMBER_SETTINGS_KEY],
    setupClass:'number-settings',
  },
  screen:{playClass:'number-screen',resultClass:'number-results'},
  rules:NUMBER_RULES,
  artwork(root) {
    root.classList.add('number-art');
    root.append(el('b','number-negative','−3'),el('b','number-choice','9'),el('b','number-positive','+6'));
  },
  history:numberHistoryHandler,
  operations:{
    numberCard:{
      independent:true,
      closedCode:'numberClosed',
      sound:'select',
      isCurrent:(fields,base,round)=>round.own?.sequence === fields.sequence && round.turn === base.turn,
    },
  },
  publicSound(round,previous) {
    if (round.phase === previous.phase && round.turn === previous.turn) return;
    if (round.phase === 'select') return 'ready';
    if (round.phase === 'reveal') return 'reveal';
    if (round.phase === 'judgment') return round.judgment.duplicates.length ? 'miss' :
      round.judgment.winner ? 'score' : 'draw';
  },
};
