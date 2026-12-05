import { Client, handle_file } from '@gradio/client';

let cachedGradioClient = null;
let cachedSpaceKey = '';

async function getBlackBearGradioClient(spaceId, hfToken) {
  const key = `${spaceId}::${hfToken || ''}`;
  if (cachedGradioClient && cachedSpaceKey === key) {
    return cachedGradioClient;
  }
  const opts = hfToken ? { hf_token: hfToken.trim() } : {};
  cachedGradioClient = await Client.connect(spaceId || 'voidful/blackbear-asr-demo', opts);
  cachedSpaceKey = key;
  return cachedGradioClient;
}

/**
 * Transcribe a WAV chunk using OpenFormosa BlackBear-ASR on Hugging Face Spaces.
 */
export async function transcribeWithBlackBearHF(wavBlob, { spaceId, hfToken, hotwords = [] }) {
  const client = await getBlackBearGradioClient(spaceId, hfToken);
  const hotwordStr = hotwords.slice(0, 24).join(', ');
  const result = await client.predict('/run', {
    audio: handle_file(wavBlob),
    lang: '臺灣國語 Mandarin',
    task: '轉寫 Transcribe',
    hotwords: hotwordStr,
    punctuation: false,
    question: '',
  });
  const text = Array.isArray(result?.data) ? result.data[0] : result?.data;
  return typeof text === 'string' ? text.trim() : '';
}

/**
 * Transcribe a WAV chunk using the companion self-hosted BlackBear-ASR FastAPI server.
 */
export async function transcribeWithSelfHostedBlackBear(wavBlob, { serverUrl, hotwords = [] }) {
  const base = (serverUrl || 'http://localhost:8000').replace(/\/+$/, '');
  const form = new FormData();
  form.append('file', wavBlob, 'chunk.wav');
  form.append('language', 'zh');
  form.append('punctuation', 'false');
  if (hotwords.length > 0) {
    form.append('hotwords', hotwords.slice(0, 24).join(','));
  }

  const res = await fetch(`${base}/transcribe`, {
    method: 'POST',
    body: form,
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

    // Buffer of WebSpeech text accumulated since the last BlackBear chunk commit
    this.unverifiedFinals = '';
    this.currentInterim = '';
    this.lastSpeechResultStartMs = 0;
  }

  start() {
    this.active = true;
    const mode = this.settings.asrMode;

    // On iPad/iPhone WebKit, running SpeechRecognition + getUserMedia simultaneously causes
    // AVAudioSession mic contention. In 'hybrid' mode on iOS, let BlackBear-ASR own the mic cleanly!
    const avoidDualMicOnIOS = mode === 'hybrid' && isAppleTouchDevice();

    if (mode === 'webspeech' || (mode === 'hybrid' && !avoidDualMicOnIOS)) {
      if (isWebSpeechSupported()) {
        this._startWebSpeech();
      } else if (mode === 'webspeech') {
        this.onStatusChange?.({
          level: 'warning',
          message: '当前浏览器不支持 Web Speech，已自动切换至 BlackBear-ASR 模式。',
        });
      }
    }

    if (mode === 'blackbear-hf' || mode === 'hybrid') {
      // Warm up Gradio connection in background so first VAD chunk is fast
      getBlackBearGradioClient(this.settings.hfSpaceId, this.settings.hfToken)
        .then(() => {
          if (this.active) {
            this.onStatusChange?.({
              level: 'ready',
              message: mode === 'hybrid'
                ? 'BlackBear-ASR + 大马华语即时预览已就绪'
                : 'BlackBear-ASR 台湾黑熊模型已连接',
            });
          }
        })
        .catch((err) => {
          this.onStatusChange?.({
            level: 'warning',
            message: `BlackBear Space 连接提醒：${err?.message || '将在说话后重试'}`,
          });
        });
    } else if (mode === 'blackbear-self') {
      this.onStatusChange?.({
        level: 'ready',
        message: `已指向自建 BlackBear 服务 (${this.settings.selfHostedUrl})`,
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
    // Apple WebKit SpeechRecognition prefers 'zh-CN' over 'cmn-Hans-MY'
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
        // Hybrid mode: WebSpeech drives instant <150ms preview while BlackBear commits VAD chunks!
        if (newlyFinal) {
          this.unverifiedFinals += newlyFinal;
        }
        this.currentInterim = interim;
        const previewText = (this.unverifiedFinals + ' ' + this.currentInterim).trim();
        this.onPartial?.(previewText);
      }
    };

    rec.onerror = (e) => {
      // 'no-speech' and 'aborted' are benign during quiet pauses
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
    } catch (err) {
      console.warn('Failed to start WebSpeech:', err);
    }
  }

  /**
   * Called by SessionAudioController whenever a VAD speech phrase WAV is sliced.
   */
  handleVadChunk({ wavBlob, startMs, endMs }) {
    const mode = this.settings.asrMode;
    if (mode === 'webspeech' || this.blackBearFallbackTriggered) {
      return;
    }

    // Snapshot any WebSpeech text captured during this phrase in case BlackBear fails/throttles
    const backupWebSpeechText = (this.unverifiedFinals + ' ' + this.currentInterim).trim();
    this.unverifiedFinals = '';

    this.pendingJobs += 1;
    this.onStatusChange?.({
      level: 'processing',
      pendingJobs: this.pendingJobs,
      message: `BlackBear-ASR 正在辨识第 ${Math.round(startMs / 1000)}–${Math.round(endMs / 1000)} 秒语音…`,
    });

    const hotwords = this.settings.useHotwords ? this.hotwords : [];

    this.jobChain = this.jobChain
      .then(async () => {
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

          if (text && !text.includes('沒有語音') && !text.includes('没有语音')) {
            this.onTranscriptLog?.({ engine: 'BlackBear-ASR', text });
            this.onCommit?.(text, startMs, endMs);
            // Clear optimistic preview up to current interim
            this.onPartial?.(this.currentInterim);
          }
        } catch (err) {
          const msg = String(err?.message || err || '');
          const isQuota = /quota|rate|exceeded|ZeroGPU/i.test(msg);

          if (mode === 'hybrid' && backupWebSpeechText) {
            // Seamless zero-interruption fallback so kid never loses recited words!
            this.onTranscriptLog?.({ engine: 'zh-MY (备用)', text: backupWebSpeechText });
            this.onCommit?.(backupWebSpeechText, startMs, endMs);
            if (isQuota) {
              this.blackBearFallbackTriggered = true;
              this.onStatusChange?.({
                level: 'warning',
                message:
                  'Hugging Face 免费 ZeroGPU 今日额度已满，已无缝切换至大马华语即时引擎（可在设置填入免费 HF Token 解锁更高额度）。',
              });
              return;
            }
          } else {
            this.onStatusChange?.({
              level: 'error',
              message: isQuota
                ? 'BlackBear HF 免费 GPU 额度暂时用尽：请在右上角「设置」填入免费 Hugging Face Token，或切换混合/自建模式。'
                : `BlackBear 辨识异常：${msg.slice(0, 80)}`,
            });
          }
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
    // Wait for any in-flight BlackBear-ASR phrase requests to complete before finalizing score!
    await this.jobChain;
  }
}
