import {ROOM_DEFAULTS,ROOM_SETTINGS} from './room-settings.js';
import {settingChoices} from './settings.js';

import {TURN_SECONDS_CHOICES as seconds,DEFAULT_TURN_SECONDS as defaultSeconds,RESULT_DISPLAY_MS_CHOICES as displayMs} from './setting-presets.js';

export const TURN_SECONDS_CHOICES = seconds;
export const DEFAULT_TURN_SECONDS = defaultSeconds;
export const RESULT_DISPLAY_MS_CHOICES = displayMs;
export const TURN_GRACE_CHOICES = Object.fromEntries(ROOM_SETTINGS.filter(field=>!field.duringPlay).map(field=>[field.key,settingChoices(field)]));
export const TURN_GRACE_DEFAULTS = {readyMs:ROOM_DEFAULTS.readyMs,graceMs:ROOM_DEFAULTS.graceMs};
