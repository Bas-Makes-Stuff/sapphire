/* Dictation: records in the message box, then Sapphire turns it into text. */
import { h, icon, call, toast, ask, spin, still } from './ui.js';
import { S, prefs, savePrefs } from './app.js';
import { connect } from './connect.js';

const RATE = 16000;
const MOST = 5 * 60; // seconds
let now = null; // { stage: 'on' | 'busy', bar, stop, cancel }

export const dictating = () => Boolean(now);
/** What the message box shows instead of its buttons while it listens. */
export const voiceBar = () => now?.bar;
export const cancelVoice = () => { if (now?.stage === 'on') now.cancel(); };
export const finishVoice = () => { if (now?.stage === 'on') now.stop(); };

/** Mono sound as a WAV file, in base64, which every service reads. */
function wav(sound) {
  const v = new DataView(new ArrayBuffer(44 + sound.length * 2));
  const put = (at, t) => { for (let i = 0; i < t.length; i++) v.setUint8(at + i, t.charCodeAt(i)); };
  put(0, 'RIFF'); v.setUint32(4, 36 + sound.length * 2, true); put(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  put(36, 'data'); v.setUint32(40, sound.length * 2, true);
  for (let i = 0; i < sound.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sound[i])) * 32767, true);
  const b = new Uint8Array(v.buffer);
  let s = '';
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return btoa(s);
}
async function read(blob) {
  const buf = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) out[i] += d[i] / buf.numberOfChannels; }
  return out;
}
/** True when nobody spoke: listening AIs tend to make something up for silence. */
function quiet(sound) {
  const step = RATE / 20;
  let loud = 0;
  for (let at = 0; at + step <= sound.length; at += step) { let sum = 0; for (let i = at; i < at + step; i++) sum += sound[i] ** 2; if (Math.sqrt(sum / step) > 0.006) loud++; }
  return loud < 3;
}

/** Starts listening. `insert` gets the text, `redraw` shows or hides the bar. */
export async function dictate({ insert, redraw }) {
  if (now) return;
  const who = S.voice;
  if (!who) { connect('google', { why: 'Dictation', then: () => dictate({ insert, redraw }) }); return; }
  if (prefs().voice !== who.id) {
    const ok = await ask({ title: 'Dictate your message', text: `Your voice goes to ${who.name}, which turns it into text.${who.learns ? ' Its maker may learn from free use, so leave private things out.' : ''} Sapphire keeps no recording.`, ok: 'Start' });
    if (!ok) return;
    savePrefs({ voice: who.id });
  }
  let mic;
  try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) {
    toast(e.name === 'NotFoundError' ? 'No microphone found. Plug one in and try again.' : `Sapphire can't use the microphone. Allow it in ${S.info.platform === 'darwin' ? 'System Settings > Privacy & Security > Microphone' : 'Windows Settings > Privacy & security > Microphone'}.`, 7000);
    return;
  }
  if (now) { mic.getTracks().forEach((t) => t.stop()); return; }
  const ctx = new AudioContext();
  const meter = ctx.createAnalyser();
  meter.fftSize = 512;
  ctx.createMediaStreamSource(mic).connect(meter);
  const rec = new MediaRecorder(mic);
  const parts = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  const levels = h('div.levels', { 'aria-hidden': 'true' }, Array.from({ length: 32 }, () => h('i')));
  const time = h('span.clock', '0:00');
  const bar = h('div.tools.voice', { role: 'group', 'aria-label': 'Dictation' },
    h('button.icon-btn', { type: 'button', 'aria-label': 'Cancel dictation', title: 'Cancel (Escape)', onclick: () => now?.cancel() }, icon('x')), h('i.rec'), time, levels,
    h('button.send', { type: 'button', 'aria-label': 'Finish dictation', title: 'Finish (Enter)', onclick: () => now?.stop() }, icon('check')));
  const began = performance.now();
  const data = new Float32Array(meter.fftSize);
  const seen = Array(32).fill(0);
  let timer = 0;
  const end = () => { clearInterval(timer); mic.getTracks().forEach((t) => t.stop()); ctx.close().catch(() => {}); };
  timer = setInterval(() => {
    const s = Math.floor((performance.now() - began) / 1000);
    time.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    meter.getFloatTimeDomainData(data);
    seen.push(Math.min(1, Math.sqrt(data.reduce((n, x) => n + x * x, 0) / data.length) * 9));
    seen.shift();
    if (!still()) [...levels.children].forEach((el, i) => { el.style.transform = `scaleY(${0.12 + seen[i] * 0.88})`; });
    if (s >= MOST) { toast('Five minutes is the most for one dictation.'); now?.stop(); }
  }, 80);
  now = {
    stage: 'on', bar,
    cancel: () => { rec.onstop = null; rec.stop(); end(); now = null; redraw(); },
    stop: () => {
      if (now.stage !== 'on') return;
      now.stage = 'busy';
      now.bar = h('div.tools.voice', { role: 'status' }, spin(), h('span.busy', 'Writing it down'), h('span.grow'));
      rec.onstop = async () => {
        end();
        let text = '';
        try {
          const sound = await read(new Blob(parts, { type: rec.mimeType }));
          if (!quiet(sound)) ({ text } = await call('POST', 'transcribe', { audio: wav(sound) }));
          if (!text) toast("I didn't hear anything. Check that the right microphone is on.", 5000);
        } catch (e) { toast(e.message, 6000); }
        now = null;
        if (text) insert(text);
        redraw();
      };
      rec.stop();
      redraw();
    },
  };
  // The microphone was unplugged: use what was said so far.
  mic.getAudioTracks()[0].onended = () => finishVoice();
  rec.start(1000);
  redraw();
}

addEventListener('keydown', (e) => {
  if (now?.stage !== 'on' || document.querySelector('dialog[open]')) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); now.cancel(); } else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); now.stop(); }
}, true);
