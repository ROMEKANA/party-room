const STORAGE_KEY = 'party-room-sound-enabled';
const VOLUME = 0.09;
const MAX_WAIT_MS = 1200;
const TONES = {
  select: [[740,0,.045]],
  confirm: [[523,0,.095],[784,.06,.13]],
  deselect: [[440,0,.07]],
  open: [[587,0,.062],[880,.047,.105]],
  close: [[587,0,.06],[392,.042,.085]],
};

let enabled = true;
try {
  enabled = localStorage.getItem(STORAGE_KEY) !== 'false';
} catch {}

let context, resumed, generation = 0, request = 0;
const playing = new Set();

export const soundEnabled = ()=>enabled;

function stopPlaying() {
  for (const oscillator of playing) {
    oscillator.disconnect();
    try {
      oscillator.stop();
    } catch {}
  }
  playing.clear();
}

function discardSounds() {
  generation++;
  stopPlaying();
}

export function setSoundEnabled(next) {
  if (enabled !== next) discardSounds();
  enabled = next;
  try {
    localStorage.setItem(STORAGE_KEY,String(enabled));
  } catch {}
}

document.addEventListener('visibilitychange',()=>{
  if (document.hidden) discardSounds();
});
window.addEventListener('pagehide',discardSounds);

function soundContext(userGesture) {
  if (context?.state === 'running' || !userGesture) return context;
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  if (!Audio) return;
  if (!context || context.state === 'closed') context = new Audio();
  if (context.state !== 'running') resumed = context.resume().catch(()=>{});
  return context;
}

function playTones(audio,tones) {
  stopPlaying();
  const now = audio.currentTime;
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

export function prepareSound(kind,userGesture = true) {
  if (!enabled || document.hidden || !Object.hasOwn(TONES,kind)) return;
  try {
    const audio = soundContext(userGesture);
    if (!audio || (!userGesture && audio.state !== 'running')) return;
    const epoch = generation, preparedAt = performance.now(), previousRequest = request;
    let used = false;
    const valid = ()=>enabled && !document.hidden && generation === epoch &&
      performance.now() - preparedAt <= MAX_WAIT_MS;
    return ()=>{
      if (used || request !== previousRequest || !valid()) return;
      used = true;
      const currentRequest = ++request;
      const play = ()=>{
        if (request !== currentRequest || !valid() || audio.state !== 'running') return;
        try {
          playTones(audio,TONES[kind]);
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

export function playSound(kind,userGesture = true) {
  prepareSound(kind,userGesture)?.();
}
