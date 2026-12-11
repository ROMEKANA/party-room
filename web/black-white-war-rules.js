import {RESULT_DISPLAY_MS_CHOICES,TURN_SECONDS_CHOICES} from './time-settings.js';

export const WAR_CARDS = [1,2,3,4,5,6,7,8];
export const WAR_CHOICES = {
  mode:['alternate','sealed'],
  oppositeOnly:[false,true],
  seconds:TURN_SECONDS_CHOICES,
  revealMs:[500,...RESULT_DISPLAY_MS_CHOICES],
  judgmentMs:RESULT_DISPLAY_MS_CHOICES,
};
export const WAR_DEFAULTS = {
  mode:'alternate',oppositeOnly:false,seconds:20,revealMs:500,judgmentMs:1500,
};
export const warColor = card => card % 2 === 1 ? 'black' : 'white';
