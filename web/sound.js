import {readStorage,writeStorage} from './storage.js';

const STORAGE_KEY = 'party-room-sound-enabled';
const VOLUME = 0.09;
const MAX_WAIT_MS = 1200;
const TONES = {
  select: [[740,0,.045]],
  confirm: [[523,0,.095],[784,.06,.13]],
  deselect: [[440,0,.07]],
  open: [[587,0,.062],[880,.047,.105]],
  close: [[587,0,.06],[392,.042,.085]],
  place: [[484,0,.054],[605,.026,.069]],
  start: [[392,0,.10],[523,.07,.12],[698,.15,.15]],
  ready: [[660,0,.075],[880,.055,.09]],
  reveal: [[475,0,.065],[710,.035,.080]],
  score: [[523,0,.09],[659,.052,.09],[880,.11,.14]],
  miss: [[436,0,.085],[326,.06,.11]],
  drop: [[302,0,.075],[226,.045,.105]],
  hit: [[294,0,.085],[164,.03,.115]],
  guard: [[392,0,.077],[494,.035,.106]],
  heal: [[440,0,.086],[587,.05,.115],[740,.105,.14]],
  charge: [[370,0,.070],[554,.046,.10]],
  power: [[522,0,.08],[740,.048,.10],[988,.10,.12]],
  day: [[392,0,.082],[587,.052,.093],[784,.11,.13]],
  night: [[494,0,.09],[370,.065,.12],[247,.13,.14]],
  draw: [[440,0,.10],[330,.066,.14],[440,.138,.14]],
  finish: [[523,0,.11],[659,.066,.12],[784,.132,.14],[1047,.20,.23]],
  specialWin: [[523,0,.10],[659,.057,.11],[880,.114,.12],[1047,.17,.12],[1319,.235,.24]],
};

let enabled = readStorage('localStorage',STORAGE_KEY) !== 'false';

export const PUBLIC_SOUND = 1;
export const RESULT_SOUND = 2;
let context, resumed, generation = 0, request = 0;
let activePriority = 0, activeUntil = 0;
const playing = new Set();

export const soundEnabled = ()=>enabled;

function stopPlaying() {
  activeUntil = 0;
  for (const oscillator of playing) {
    oscillator.disconnect();
    try {
      oscillator.stop();
    } catch {}
  }
  playing.clear();
}

export function discardSounds() {
  generation++;
  stopPlaying();
}

export function setSoundEnabled(next) {
  if (enabled !== next) discardSounds();
  enabled = next;
  writeStorage('localStorage',STORAGE_KEY,String(enabled));
}

globalThis.document?.addEventListener('visibilitychange',discardSounds);
globalThis.window?.addEventListener('pagehide',discardSounds);
globalThis.window?.addEventListener('offline',discardSounds);

function unlockSound(event) {
  if (!event.isTrusted || !enabled || document.hidden) return;
  try { soundContext(true); } catch {}
}
globalThis.document?.addEventListener('pointerup',unlockSound,{capture:true,passive:true});
globalThis.document?.addEventListener('keydown',unlockSound,{capture:true});

function soundContext(userGesture) {
  if (context?.state === 'running' || !userGesture) return context;
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  if (!Audio) return;
  if (!context || context.state === 'closed') context = new Audio();
  if (context.state !== 'running' && !resumed) {
    resumed = context.resume().catch(()=>{}).finally(()=>{ resumed = undefined; });
  }
  return context;
}

function playTones(audio,tones,priority) {
  stopPlaying();
  const now = audio.currentTime;
  activePriority = priority;
  activeUntil = now + Math.max(...tones.map(([,delay,duration])=>delay+duration));
  for (const [frequency,delay,duration] of tones) {
    const start = now + delay;
    const oscillator = audio.createOscillator();
    const envelope = audio.createGain();
    oscillator.frequency.value = frequency;
    envelope.gain.setValueAtTime(0,start);
    envelope.gain.linearRampToValueAtTime(VOLUME,start + .006);
    envelope.gain.exponentialRampToValueAtTime(.001,start + duration);
    oscillator.connect(envelope);
    envelope.connect(audio.destination);
    oscillator.onended = ()=>{
      playing.delete(oscillator);
      oscillator.disconnect();
      envelope.disconnect();
    };
    oscillator.start(start);
    oscillator.stop(start + duration);
    playing.add(oscillator);
  }
}

export function prepareSound(kind,userGesture = true,priority = 0) {
  if (!enabled || document.hidden || !Object.hasOwn(TONES,kind)) return;
  try {
    const audio = soundContext(userGesture);
    if (!audio || (!userGesture && audio.state !== 'running')) return;
    const epoch = generation, preparedAt = performance.now(), previousRequest = request;
    const blocked = ()=>priority < activePriority && audio.currentTime < activeUntil;
    let used = false;
    const valid = ()=>enabled && !document.hidden && generation === epoch &&
      performance.now() - preparedAt <= MAX_WAIT_MS;
    return ()=>{
      if (used || request !== previousRequest || !valid() || blocked()) return;
      used = true;
      const currentRequest = ++request;
      const play = ()=>{
        if (request !== currentRequest || !valid() || audio.state !== 'running' || blocked()) return;
        try {
          playTones(audio,TONES[kind],priority);
        } catch {
          // Audio remains optional when the browser rejects playback.
        }
      };
      if (audio.state === 'running') play();
      else resumed?.then(play);
    };
  } catch {
    // Unsupported or blocked audio must leave the original action usable.
  }
}

export function playSound(kind,userGesture = true,priority = 0) {
  prepareSound(kind,userGesture,priority)?.();
}
