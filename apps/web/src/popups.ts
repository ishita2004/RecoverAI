import type { Notice } from './api/types';

/** Pop-ups outside the page, like the ones of Microsoft Teams. The browser asks the person first. */
export type Allowed = 'granted' | 'denied' | 'default' | 'none';
export const allowed = (): Allowed => ('Notification' in window ? Notification.permission : 'none');
export const askToAllow = async (): Promise<Allowed> => ('Notification' in window ? Notification.requestPermission() : 'none');

export function desktop(n: Pick<Notice, 'id' | 'title' | 'text' | 'name' | 'case_id'>, silent: boolean, onOpen: () => void) {
  if (allowed() !== 'granted') return false;
  try {
    // The same `tag` in two open windows shows one pop-up, not two.
    const popup = new Notification(n.name ? `${n.name} (${n.case_id})` : `RecoverAI ${n.case_id}`, { body: `${n.title}\n${n.text}`, tag: n.id, silent });
    popup.onclick = () => { window.focus(); popup.close(); onOpen(); };
    return true;
  } catch { return false; } // Some phones have it but do not let a page use it.
}

const KEY = 'recoverai_sound';
export const soundOn = () => localStorage.getItem(KEY) !== 'off';
export const setSound = (on: boolean) => localStorage.setItem(KEY, on ? 'on' : 'off');

let audio: AudioContext | null = null;
/** Two soft notes, made here, so there is no sound file. A browser stays silent until the person has clicked something. */
export function chime() {
  if (!soundOn() || !('AudioContext' in window)) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume();
    [[659, 0], [880, 0.13]].forEach(([tone, wait]) => {
      const at = audio!.currentTime + wait, note = audio!.createOscillator(), loud = audio!.createGain();
      note.frequency.value = tone;
      loud.gain.setValueAtTime(0, at);
      loud.gain.linearRampToValueAtTime(0.12, at + 0.02);
      loud.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
      note.connect(loud).connect(audio!.destination);
      note.start(at);
      note.stop(at + 0.5);
    });
  } catch { /* No sound is fine. */ }
}

/** Calls `f` again and again. A browser slows the timers of a hidden page down to one a minute, but not those of a worker. */
export function every(ms: number, f: () => void) {
  if ('Worker' in window) {
    try {
      const url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ms})`], { type: 'text/javascript' }));
      const worker = new Worker(url);
      URL.revokeObjectURL(url);
      worker.onmessage = f;
      return () => worker.terminate();
    } catch { /* Then the normal timer. */ }
  }
  const t = setInterval(f, ms);
  return () => clearInterval(t);
}
