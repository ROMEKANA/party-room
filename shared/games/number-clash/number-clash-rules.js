// Preserve the old browser import path and derive its exports from the declarations.
import {NUMBER_DEFAULTS,NUMBER_FIELDS,numberSettingsSummary} from './settings.js';
import {handCards,pointCards} from './rules.js';
import {settingChoices} from '../../core/settings.js';

export {NUMBER_DEFAULTS,handCards,numberSettingsSummary,pointCards};
export const NUMBER_CHOICES = Object.fromEntries(NUMBER_FIELDS.map(field=>[field.key,settingChoices(field)]));
export const NUMBER_BASIC_FIELDS = Object.fromEntries(NUMBER_FIELDS.slice(0,3).map(field=>[field.key,field.label]));
