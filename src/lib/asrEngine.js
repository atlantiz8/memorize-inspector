const INTERIM_TAIL_CHARS = 2;
const MIN_COMMIT_CHARS = 3;
// Android Chrome may keep an utterance open long after the child stops; text unchanged this long is settled
const INTERIM_SETTLE_MS = 1200;

export function isAndroid() {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}

export function isWebSpeechSupported() {
  return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

/**
 * Live Mandarin recognition through the browser's SpeechRecognition.
 * Chrome has no Malaysian Mandarin locale (cmn-Hans-MY recognises nothing), so it
 * listens in zh-CN; the fuzzy pinyin aligner absorbs the Malaysian accent.
 */
export class WebSpeechSession {
  constructor({ getElapsedMs, onCommit, onPartial, onStatusChange, onTranscriptLog }) {
    this.getElapsedMs = getElapsedMs;
    this.onCommit = onCommit;
    this.onPartial = onPartial;
    this.onStatusChange = onStatusChange;
    this.onTranscriptLog = onTranscriptLog;

    this.active = false;
    this.fatal = false;
    this.recognition = null;
    // Text of the utterance Chrome is still recognising, and how much of it is already committed
    this.utterance = '';
    this.committedLen = 0;
    this.phraseStartMs = 0;
    this.settleTimer = null;
  }

  start() {
    if (!isWebSpeechSupported()) {
      this.onStatusChange?.({
        level: 'error',
        message: '当前浏览器不支持语音识别，请用 Chrome 或 Edge 打开。',
      });
      return;
    }
    this.active = true;
    this.recognition = this._createRecognition();
    try {
      this.recognition.start();
    } catch (err) {
      console.warn('Failed to start WebSpeech:', err);
    }
    this.onStatusChange?.({ level: 'ready', message: '浏览器语音识别已启动，请开始背诵' });
  }

  /** Drop the current recognition run; onend starts a fresh one. */
  restart() {
    try {
      this.recognition?.abort();
    } catch {
      // ignore
    }
  }

  /** Ends listening; the phrase still in progress counts as said. */
  stop() {
    if (this.active) this._endUtterance(this.utterance);
    this.active = false;
    if (this.recognition) {
      this.recognition.onend = null;
      try {
        this.recognition.stop();
      } catch {
        // ignore
      }
      this.recognition = null;
    }
    this.onPartial?.('');
  }

  _createRecognition() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRec();
    rec.lang = 'zh-CN';
    // Android Chrome in continuous mode holds back zh-CN results until the session ends;
    // one-utterance sessions stream live and onend starts the next one.
    rec.continuous = !isAndroid();
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      if (!this.active) return;
      let interim = '';
      let newlyFinal = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const txt = res[0]?.transcript || '';
        if (res.isFinal) newlyFinal += txt;
        else interim += txt;
      }

      if (newlyFinal.trim()) {
        this.onTranscriptLog?.({ engine: '浏览器听写', text: newlyFinal.trim() });
        this._endUtterance(newlyFinal.trim());
        return;
      }
      if (!this.utterance && interim) this.phraseStartMs = this.getElapsedMs?.() || 0;
      this.utterance = interim.trim();
      if (this.utterance) this.onTranscriptLog?.({ engine: '浏览器听写', text: this.utterance });
      // Android Chrome may not finalise for a whole paragraph, so commit the settled part as it grows;
      // Chrome still revises the last couple of characters.
      const stableLen = this.utterance.length - INTERIM_TAIL_CHARS;
      if (stableLen - this.committedLen >= MIN_COMMIT_CHARS) this._commitThrough(stableLen);
      this.onPartial?.(this.utterance.slice(this.committedLen));
      clearTimeout(this.settleTimer);
      this.settleTimer = setTimeout(() => {
        if (!this.active) return;
        this._commitThrough(this.utterance.length);
        this.onPartial?.('');
      }, INTERIM_SETTLE_MS);
    };

    rec.onerror = (e) => {
      const err = e.error;
      if (!err || err === 'no-speech' || err === 'aborted') return;
      console.warn('WebSpeech error:', err);
      if (err === 'audio-capture') {
        this.onStatusChange?.({
          level: 'error',
          message: '麦克风被其他程序占用，语音识别听不到声音。请关闭其他录音或通话程序后重试。',
        });
        return;
      }
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        this.fatal = true;
        this.onStatusChange?.({
          level: 'error',
          message:
            '浏览器语音识别被拒绝：请允许麦克风，并用 Chrome / Edge 直接打开（不要用 WhatsApp/微信内置浏览器或无痕模式）。',
        });
        return;
      }
      if (err === 'network') {
        this.onStatusChange?.({
          level: 'error',
          message: '浏览器语音识别连不上 Google 语音服务，请检查网络后重试。',
        });
      }
    };

    // Chrome ends continuous recognition after silences; keep it alive for the whole recitation.
    rec.onend = () => {
      if (!this.active) return;
      this._endUtterance(this.utterance);
      if (this.fatal) return;
      try {
        rec.start();
      } catch {
        // ignore rapid restart race
      }
    };

    return rec;
  }

  _commitThrough(len) {
    const fresh = this.utterance.slice(this.committedLen, len).trim();
    this.committedLen = Math.max(this.committedLen, len);
    if (!fresh) return;
    const nowMs = this.getElapsedMs?.() || 0;
    this.onCommit?.(fresh, Math.max(0, this.phraseStartMs || nowMs - 1800), nowMs);
    this.phraseStartMs = nowMs;
  }

  _endUtterance(finalText) {
    clearTimeout(this.settleTimer);
    this.utterance = finalText || '';
    this._commitThrough(this.utterance.length);
    this.utterance = '';
    this.committedLen = 0;
    this.onPartial?.('');
  }
}
