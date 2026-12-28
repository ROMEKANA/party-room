import {clientGames} from './core/game-registration.js';
import {GAMES,GAME_IDS} from './games.js';
import {button,el} from './core/dom.js';

export function gameCard(id) {
  const game = GAMES[id];
  const registered = clientGames.get(id);
  if (registered?.artwork) {
    const artwork = el('span','game-art');
    artwork.setAttribute('aria-hidden','true');
    registered.artwork(artwork);
    return [artwork,el('strong','',game.title)];
  }
  return [el('span','game-art'),el('strong','',game.title)];
}
export function lobby(root,s,send,open) {
  const host = s.host===s.me;
  const active = GAME_IDS.indexOf(s.selectedGame);
  const cover = el('div','game-cover');
  cover.append(...gameCard(s.selectedGame));
  const shift = offset=>send('browse',{choice:GAME_IDS[(active+offset+GAME_IDS.length)%GAME_IDS.length]});
  const controls = el('div','game-switch');
  const prev = button('‹',()=>shift(-1)), next = button('›',()=>shift(1));
  prev.setAttribute('aria-label','前のゲーム');
  next.setAttribute('aria-label','次のゲーム');
  prev.disabled = next.disabled = !host;
  controls.append(prev,button('ゲーム一覧',()=>open('gameList')),next);
  const choose = button('このゲームを選択する',()=>send('choose',{choice:s.selectedGame}),'primary');
  choose.disabled = !host;
  root.append(cover,controls,choose);
  if (!host) root.append(el('p','deck-message','ホストがゲームを選択します。'));
}
