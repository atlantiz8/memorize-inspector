import { gradioUploadBlob, gradioCallEndpoint } from './gradioRest';
import { encodeWavFromFloat32 } from './audioRecorder';

const QUOTA_KEY = 'mi_blackbear_quota_until';
const QUOTA_COOLDOWN_MS = 60 * 60 * 1000;

export function isBlackBearQuotaCoolingDown() {
  try {
    return Number(localStorage.getItem(QUOTA_KEY) || 0) > Date.now();
  } catch {
    return false;
  }
}

export function markBlackBearQuotaExhausted() {
  try {
    localStorage.setItem(QUOTA_KEY, String(Date.now() + QUOTA_COOLDOWN_MS));
  } catch {
    // ignore
  }
}

export function isQuotaError(msg) {
  return /quota|exceeded|ZeroGPU|GPU task|rate.?limit|耗尽|額度|额度/i.test(String(msg || ''));
}

/**
 * Verify a whole recitation with BlackBear-ASR in as few calls as possible.
 * The HF Space reserves ~60s of ZeroGPU quota per call regardless of clip length,
 * so we send <=50s segments once at the end instead of one call per phrase.
 */
export async function verifyFullRecordingWithBlackBear(pcm16k, settings, hotwords = [], onProgress) {
  if (!pcm16k || pcm16k.length < 16000) return '';
  if (isBlackBearQuotaCoolingDown()) {
    throw new Error('BlackBear quota cooling down');
  }
  const SEG = 16000 * 50;
  const total = Math.ceil(pcm16k.length / SEG);
  const parts = [];
  for (let i = 0; i < total; i++) {
    onProgress?.(i + 1, total);
    const seg = pcm16k.subarray(i * SEG, Math.min(pcm16k.length, (i + 1) * SEG));
    if (seg.length < 8000) continue;
    try {
      const text = await transcribeWithBlackBearHF(encodeWavFromFloat32(seg), {
        spaceId: settings.hfSpaceId,
        hfToken: settings.hfToken,
        hotwords: settings.useHotwords ? hotwords : [],
      });
      if (text && !text.includes('沒有語音') && !text.includes('没有语音')) {
        parts.push(text);
      }
    } catch (err) {
      if (isQuotaError(err?.message)) markBlackBearQuotaExhausted();
      throw err;
    }
  }
  return parts.join('');
}

/**
 * Transcribe a WAV chunk using OpenFormosa BlackBear-ASR on Hugging Face Spaces
 * via stateless zero-cookie REST (`credentials: 'omit'`).
 */
export async function transcribeWithBlackBearHF(wavBlob, { spaceId, hfToken, hotwords = [] }) {
  const targetSpace = spaceId || 'voidful/blackbear-asr-demo';
  const fileData = await gradioUploadBlob(
    targetSpace,
    wavBlob,
    'speech.wav',
    hfToken
  );

  const hotwordStr = hotwords.slice(0, 24).join(', ');
  const output = await gradioCallEndpoint(
    targetSpace,
    'run',
    [
      fileData,
      '臺灣國語 Mandarin',
      '轉寫 Transcribe',
      hotwordStr,
      false,
      '',
    ],
    hfToken
  );

  const text = Array.isArray(output) ? output[0] : output;
  return typeof text === 'string' ? text.trim() : '';
}

/**
 * Transcribe a WAV chunk using the companion self-hosted BlackBear-ASR FastAPI server.
 */
export async function transcribeWithSelfHostedBlackBear(wavBlob, { serverUrl, hotwords = [] }) {
  const base = (serverUrl || 'http://localhost:8000').replace(/\/+$/, '');
  const fileObj =
    typeof File !== 'undefined'
      ? new File([wavBlob], 'chunk.wav', { type: 'audio/wav' })
      : wavBlob;

  const form = new FormData();
  form.append('file', fileObj, 'chunk.wav');
  form.append('language', 'zh');
  form.append('punctuation', 'false');
  if (hotwords.length > 0) {
    form.append('hotwords', hotwords.slice(0, 24).join(','));
  }

  const res = await fetch(`${base}/transcribe`, {
    method: 'POST',
    body: form,
    mode: 'cors',
    credentials: 'omit',
  });
  if (!res.ok) {
    throw new Error(`Self-hosted BlackBear HTTP ${res.status}`);
  }
  const data = await res.json();
  return (data.text || '').trim();
}

export function isWebSpeechSupported() {
  return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function isAppleTouchDevice() {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/**
 * Unified ASR orchestrator supporting:
 * - 'hybrid'         : Instant Malaysian WebSpeech live preview + BlackBear-ASR authoritative VAD verification
 * - 'blackbear-hf'   : Pure BlackBear-ASR via Hugging Face Space (Zero setup on GitHub Pages)
 * - 'blackbear-self' : Self-hosted BlackBear-ASR Python server (server/blackbear_server.py)
 * - 'webspeech'      : Browser-native Malaysian Mandarin (cmn-Hans-MY) only
 */
export class AsrSessionOrchestrator {
  constructor({
    settings,
    hotwords = [],
    getElapsedMs,
    onCommit,
    onPartial,
    onStatusChange,
    onTranscriptLog,
  }) {
    this.settings = settings;
    this.hotwords = hotwords;
    this.getElapsedMs = getElapsedMs;
    this.onCommit = onCommit;
    this.onPartial = onPartial;
    this.onStatusChange = onStatusChange;
    this.onTranscriptLog = onTranscriptLog;

    this.active = false;
    this.recognition = null;
    this.pendingJobs = 0;
    this.jobChain = Promise.resolve();
    this.blackBearFallbackTriggered = false;
    this.webSpeechRunning = false;
    this.consecutiveFailures = 0;

    this.unverifiedFinals = '';
    this.currentInterim = '';
    this.lastSpeechResultStartMs = 0;
  }

  start() {
    this.active = true;
    const mode = this.settings.asrMode;
    const coolingDown = isBlackBearQuotaCoolingDown();
    if (coolingDown && mode !== 'blackbear-self' && mode !== 'webspeech') {
      this.blackBearFallbackTriggered = true;
    }
    // iPad: avoid two mic consumers unless BlackBear is unavailable anyway
    const avoidDualMicOnIOS = mode === 'hybrid' && isAppleTouchDevice() && !coolingDown;

    if (
      mode === 'webspeech' ||
      this.blackBearFallbackTriggered ||
      (mode === 'hybrid' && !avoidDualMicOnIOS)
    ) {
      if (isWebSpeechSupported()) {
        this._startWebSpeech();
      } else if (mode === 'webspeech') {
        this.onStatusChange?.({
          level: 'warning',
          message: '当前浏览器不支持 Web Speech，请切换至 BlackBear-ASR 模式。',
        });
      }
    }

    if (this.blackBearFallbackTriggered) {
      this.onStatusChange?.({
        level: 'warning',
        message: 'BlackBear 免费 GPU 额度冷却中（约 1 小时），本次使用浏览器大马华语引擎判断。',
      });
    } else if (mode === 'hybrid') {
      this.onStatusChange?.({
        level: 'ready',
        message: avoidDualMicOnIOS
          ? 'BlackBear-ASR 平板语音监听已就绪，请开始背诵'
          : '大马华语即时判断已就绪（交卷后 BlackBear 整段复核），请开始背诵',
      });
    } else if (mode === 'blackbear-hf') {
      this.onStatusChange?.({
        level: 'ready',
        message: 'BlackBear-ASR 台湾黑熊模型已就绪，请开始背诵',
      });
    } else if (mode === 'blackbear-self') {
      this.onStatusChange?.({
        level: 'ready',
        message: `已连接自建 BlackBear 服务 (${this.settings.selfHostedUrl})`,
      });
    } else {
      this.onStatusChange?.({
        level: 'ready',
        message: `浏览器即时语音 (${this.settings.webSpeechLang}) 已启动`,
      });
    }
  }

  _startWebSpeech() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return;

    const rec = new SpeechRec();
    const preferredLang = this.settings.webSpeechLang || 'cmn-Hans-MY';
    rec.lang = isAppleTouchDevice() && preferredLang === 'cmn-Hans-MY' ? 'zh-CN' : preferredLang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      if (!this.active) return;
      const nowMs = this.getElapsedMs ? this.getElapsedMs() : 0;
      let interim = '';
      let newlyFinal = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const txt = res[0]?.transcript || '';
        if (res.isFinal) {
          newlyFinal += txt;
        } else {
          interim += txt;
        }
      }

      const usePureWebSpeech =
        this.settings.asrMode === 'webspeech' || this.blackBearFallbackTriggered;

      if (usePureWebSpeech) {
        if (newlyFinal.trim()) {
          const startMs = Math.max(0, this.lastSpeechResultStartMs || nowMs - 1800);
          this.lastSpeechResultStartMs = nowMs;
          this.onTranscriptLog?.({ engine: 'zh-MY', text: newlyFinal.trim() });
          this.onCommit?.(newlyFinal.trim(), startMs, nowMs);
          this.currentInterim = '';
          this.onPartial?.('');
        } else {
          if (!this.currentInterim && interim) {
            this.lastSpeechResultStartMs = nowMs;
          }
          this.currentInterim = interim;
          this.onPartial?.(interim);
        }
      } else {
        if (newlyFinal) {
          this.unverifiedFinals += newlyFinal;
        }
        this.currentInterim = interim;
        const previewText = (this.unverifiedFinals + ' ' + this.currentInterim).trim();
        this.onPartial?.(previewText);
      }
    };

    rec.onerror = (e) => {
      if (e.error && e.error !== 'no-speech' && e.error !== 'aborted') {
        console.warn('WebSpeech warning:', e.error);
      }
    };

    rec.onend = () => {
      if (this.active) {
        try {
          rec.start();
        } catch {
          // ignore rapid restart race
        }
      }
    };

    try {
      rec.start();
      this.recognition = rec;
      this.webSpeechRunning = true;
    } catch (err) {
      console.warn('Failed to start WebSpeech:', err);
    }
  }

  handleVadChunk({ wavBlob, startMs, endMs }) {
    const mode = this.settings.asrMode;
    if (mode === 'webspeech' || this.blackBearFallbackTriggered) {
      return;
    }
    // Hybrid with live browser speech: BlackBear verifies once after finishing (saves GPU quota)
    if (mode === 'hybrid' && this.webSpeechRunning) {
      return;
    }

    const backupWebSpeechText = (this.unverifiedFinals + ' ' + this.currentInterim).trim();
    this.unverifiedFinals = '';

    this.pendingJobs += 1;
    this.onStatusChange?.({
      level: 'processing',
      pendingJobs: this.pendingJobs,
      message: `BlackBear-ASR 正在辨识第 ${Math.round(startMs / 1000)}–${Math.round(endMs / 1000)} 秒语音…`,
    });

    const hotwords = this.settings.useHotwords ? this.hotwords : [];

    this.jobChain = this.jobChain.then(async () => {
      try {
        let text = '';
        if (mode === 'blackbear-self') {
          text = await transcribeWithSelfHostedBlackBear(wavBlob, {
            serverUrl: this.settings.selfHostedUrl,
            hotwords,
          });
        } else {
          text = await transcribeWithBlackBearHF(wavBlob, {
            spaceId: this.settings.hfSpaceId,
            hfToken: this.settings.hfToken,
            hotwords,
          });
        }

        this.consecutiveFailures = 0;
        if (text && !text.includes('沒有語音') && !text.includes('没有语音')) {
          this.onTranscriptLog?.({ engine: 'BlackBear-ASR', text });
          this.onCommit?.(text, startMs, endMs);
          this.onPartial?.(this.currentInterim);
        }
      } catch (err) {
        const msg = String(err?.message || err || '');
        const isQuota = isQuotaError(msg);
        this.consecutiveFailures += 1;

        if (backupWebSpeechText) {
          this.onTranscriptLog?.({ engine: 'zh-MY (备用)', text: backupWebSpeechText });
          this.onCommit?.(backupWebSpeechText, startMs, endMs);
        }

        if (isQuota || this.consecutiveFailures >= 2) {
          if (isQuota) markBlackBearQuotaExhausted();
          this.blackBearFallbackTriggered = true;
          if (!this.webSpeechRunning && isWebSpeechSupported()) {
            this._startWebSpeech();
          }
          this.onStatusChange?.({
            level: 'warning',
            message: isQuota
              ? 'BlackBear 免费 GPU 额度已用完，已自动改用浏览器大马华语引擎继续听（约 1 小时后自动恢复）。刚才那句若没翻开，请再念一次。'
              : 'BlackBear 连线不稳，已自动改用浏览器大马华语引擎继续听。',
          });
          return;
        }

        this.onStatusChange?.({
          level: 'error',
          message: `BlackBear 辨识异常：${msg.slice(0, 90)}`,
        });
      } finally {
        this.pendingJobs = Math.max(0, this.pendingJobs - 1);
        if (this.pendingJobs === 0 && this.active && !this.blackBearFallbackTriggered) {
          this.onStatusChange?.({
            level: 'ready',
            pendingJobs: 0,
            message: '正在聆听背诵…',
          });
        }
      }
    });
  }

  async stopAndFlush() {
    this.active = false;
    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.stop();
      } catch {
        // ignore
      }
      this.recognition = null;
    }
    this.onPartial?.('');
    await this.jobChain;
  }
}
