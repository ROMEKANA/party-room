import {RESULT_DISPLAY_MS_CHOICES,TURN_SECONDS_CHOICES} from './time-settings.js';

export const MEMORY_DEFAULTS = {
  size:5, hp:100, seconds:30, chain:true, traps:true, trapDamage:20,
  distribution:'weighted', dealMs:650, flipMs:240, revealMs:1000,
};

export const MEMORY_CHOICES = {
  size:[4,5,6],
  hp:Array.from({length:10},(_,i)=>(i+1)*50),
  seconds:TURN_SECONDS_CHOICES,
  chain:[true,false],
  traps:[true,false],
  trapDamage:Array.from({length:11},(_,i)=>i*10),
  distribution:['weighted','uniform'],
  dealMs:[300,450,650,850,1050],
  flipMs:[120,180,240,300,360],
  revealMs:RESULT_DISPLAY_MS_CHOICES,
};

export const MEMORY_CARDS = [
  {value:10, weight:15, color:'#DC2626'},
  {value:20, weight:14, color:'#EC4899'},
  {value:30, weight:13, color:'#EA580C'},
  {value:40, weight:12, color:'#CA8A04'},
  {value:50, weight:11, color:'#65A30D'},
  {value:60, weight:9, color:'#059669'},
  {value:70, weight:8, color:'#0891B2'},
  {value:80, weight:7, color:'#2563EB'},
  {value:90, weight:6, color:'#9333EA'},
  {value:100, weight:5, color:'#D4AF37'},
];

export const MEMORY_TRAP = 'trap';
