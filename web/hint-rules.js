import {TURN_SECONDS_CHOICES} from './time-settings.js';

export const HINT_MIN_PLAYERS = 3;
export const HINT_MAX_LENGTH = 20;
export const HINT_TOPIC_MAX_LENGTH = 60;
export const HINT_SETTINGS = {seconds:60,answerSeconds:60,answerer:null,setter:null};
export const HINT_SECONDS = TURN_SECONDS_CHOICES;

export function hintText(value,max) {
  const text = typeof value === 'string' ? value.trim() : '';
  return [...text].length <= max && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(text) ? text : '';
}

export function hintAnswerSeconds(settings) {
  return HINT_SECONDS.includes(settings?.answerSeconds) ? settings.answerSeconds : HINT_SETTINGS.answerSeconds;
}

export function hintSettingsFor(saved,ids) {
  const answerer = ids.includes(saved?.answerer) ? saved.answerer : null;
  const setter = answerer && saved?.setter !== answerer && ids.includes(saved?.setter) ? saved.setter : null;
  return {
    seconds:HINT_SECONDS.includes(saved?.seconds) ? saved.seconds : HINT_SETTINGS.seconds,
    answerSeconds:hintAnswerSeconds(saved),
    answerer,setter,
  };
}
