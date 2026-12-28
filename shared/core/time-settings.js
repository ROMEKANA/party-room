import {ROOM_DEFAULTS,ROOM_SETTINGS} from './room-settings.js';
import {settingChoices} from './settings.js';

export const TURN_SECONDS_CHOICES = [1,3,5,10,15,20,30,45,60,null];
export const DEFAULT_TURN_SECONDS = 10;
export const RESULT_DISPLAY_MS_CHOICES = [750,1000,1250,1500,1750,2000,2250,2500,2750,3000];
export const TURN_GRACE_CHOICES = Object.fromEntries(ROOM_SETTINGS.filter(field=>!field.duringPlay).map(field=>[field.key,settingChoices(field)]));
export const TURN_GRACE_DEFAULTS = {readyMs:ROOM_DEFAULTS.readyMs,graceMs:ROOM_DEFAULTS.graceMs};
