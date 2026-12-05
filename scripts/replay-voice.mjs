// Plays a recorded recitation into desktop Chrome's speech recognition as a fake microphone
// and prints what Chrome heard. Needs Chrome, ffmpeg and ffprobe on the machine.
// usage: node scripts/replay-voice.mjs <clip.webm> [--continuous=false]
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const clip = resolve(process.argv[2] ?? '');
const continuous = !process.argv.includes('--continuous=false');
const PORT = 9555;
const CHROME =
  process.env.CHROME_PATH ??
  {
    win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  }[process.platform] ??
  'google-chrome';
// SpeechRecognition needs a secure page; any https page works
const PAGE = 'https://atlantiz8.github.io/memorize-inspector/speech-test.html';

const work = mkdtempSync(join(tmpdir(), 'replay-voice-'));
const wav = join(work, 'clip.wav');
execFileSync('ffmpeg', ['-loglevel', 'error', '-i', clip, '-ac', '1', '-ar', '48000', wav]);
const seconds = Number(
  execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', wav]).toString(),
);

const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${process.env.CHROME_PROFILE ?? join(work, 'profile')}`,
  '--no-first-run',
  '--use-fake-ui-for-media-stream',
  '--use-fake-device-for-media-stream',
  `--use-file-for-fake-audio-capture=${wav}%noloop`,
  PAGE,
]);

async function pageSocket() {
  for (let i = 0; i < 50; i++) {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = pages.find((p) => p.type === 'page' && p.url.startsWith('https://'));
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      // Chrome still starting
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Chrome did not open the page');
}

const listen = `globalThis.DEBUG_EVENTS = ${Boolean(process.env.DEBUG)}; new Promise((done) => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const rec = new SR();
  rec.lang = 'zh-CN';
  rec.continuous = ${continuous};
  rec.interimResults = true;
  const finals = [];
  let interim = '';
  rec.onresult = (e) => {
    interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) finals.push(e.results[i][0].transcript);
      else interim += e.results[i][0].transcript;
    }
  };
  rec.onerror = (e) => e.error !== 'no-speech' && finals.push('[' + e.error + ']');
  if (globalThis.DEBUG_EVENTS) for (const ev of ['start','audiostart','soundstart','speechstart','end']) rec.addEventListener(ev, () => finals.push('<' + ev + '>'));
  rec.onend = () => (Date.now() < stopAt ? rec.start() : done((finals.join('') + interim).trim()));
  const stopAt = Date.now() + ${Math.ceil(seconds * 1000) + 4000};
  setTimeout(() => rec.stop(), ${Math.ceil(seconds * 1000) + 4000});
  rec.start();
})`;

try {
  const ws = new WebSocket(await pageSocket());
  await new Promise((r) => (ws.onopen = r));
  await new Promise((r) => setTimeout(r, 1500)); // let the page finish loading
  const heard = await new Promise((done) => {
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id === 1) done(msg.result?.result?.value ?? JSON.stringify(msg));
    };
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: listen, awaitPromise: true, userGesture: true } }));
  });
  console.log(`${seconds.toFixed(1)}s clip, heard: ${heard}`);
  ws.close();
} finally {
  // chrome.exe hands off to child processes; kill the whole tree so the profile folder is released
  if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' });
  else chrome.kill();
  await new Promise((r) => setTimeout(r, 500));
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
