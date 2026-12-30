import {el} from './dom.js';
import {renderSettingRows} from '../components/settings.js';

export function registeredSettings(root,definition,group,readState,send,setup = false) {
  const settings = definition.settings;
  if (!settings) return;
  const initial = readState();
  const body = setup ? el('section','setup-fields'+(settings.setupClass ? ' '+settings.setupClass : '')) : root;
  if (setup) body.append(el('h2','setup-heading','基本設定'));
  renderSettingRows(body,settings.fields,{
    group,
    read:()=>{
      const live = readState();
      const state = live?.scope === initial.scope ? live : initial;
      return {values:settings.read(state),host:state.host === state.me,playing:state.playing};
    },
    send:patch=>send('settings',{settings:patch}),
  });
  if (setup) root.append(body);
}

export function registeredScreen(root,state,title,definition,view,{send,serverNow,readState,controls,open,fresh}) {
  const screen = definition.screen;
  if (!state.round && screen.ownsSetup || state.round && (typeof screen.ownsRound === 'function' ? screen.ownsRound(state) : screen.ownsRound)) {
    root.className = "game-layout party-screen "+screen.playClass;
    view.render(root,state,send,serverNow,open,controls,fresh);
    return;
  }
  if (state.playing && !screen.frameDuringPlay) {
    root.className = 'game-layout party-screen '+definition.screen.playClass;
    view.render(root,state,send,serverNow,open,controls,fresh);
    return;
  }
  if (!screen.keepRoundView) view.reset?.();
  root.replaceChildren();
  root.className = 'game-layout party-screen '+(state.round ? state.playing ? screen.playClass : screen.resultClass : 'setup-screen');
  const header = el('h1','party-title',title);
  if (state.players.find(player=>player.id === state.me)?.spectator) {
    header.append(el('span','spectator-status','観戦中'));
  }
  if (!state.round || !screen.showResultTitle || screen.showResultTitle(state)) root.append(header);
  if (state.round) view.render(root,state,send,serverNow,open,controls,fresh);
  else if (definition.setup) definition.setup(root,state,send);
  else registeredSettings(root,definition,'basic',readState,send,true);
  const actions = controls(state,send);
  if (actions) root.append(actions);
  else if (!state.round && state.me !== state.host) {
    root.append(el('p','deck-message',state.startProblem || 'ホストがゲームを開始します。'));
  }
}
