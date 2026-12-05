export function isWebSpeechSupported() {
  return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

/**
 * Live Mandarin recognition through the browser's SpeechRecognition.
 * Chrome has no Malaysian Mandarin locale (cmn-Hans-MY recognises nothing), so it
 * listens in zh-CN; the fuzzy pinyin aligner absorbs the Malaysian accent.
 */
export class WebSpeechSession {
  constructor({ getElapsedMs, onCommit, onPartial, onStatusChange, onTranscriptLog, onMicConflict }) {
    this.getElapsedMs = getElapsedMs;
    this.onCommit = onCommit;
    this.onPartial = onPartial;
    this.onStatusChange = onStatusChange;
    this.onTranscriptLog = onTranscriptLog;
    this.onMicConflict = onMicConflict;

    this.active = false;
    this.fatal = false;
    this.recognition = null;
    this.resultCount = 0;
    this.currentInterim = '';
    this.phraseStartMs = 0;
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
    if (this.active && this.currentInterim.trim()) {
      const nowMs = this.getElapsedMs?.() || 0;
      this.onCommit?.(this.currentInterim.trim(), this.phraseStartMs || nowMs, nowMs);
      this.currentInterim = '';
    }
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
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      if (!this.active) return;
      const nowMs = this.getElapsedMs?.() || 0;
      let interim = '';
      let newlyFinal = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const txt = res[0]?.transcript || '';
        if (res.isFinal) newlyFinal += txt;
        else interim += txt;
      }
      this.resultCount += 1;

      const finalText = newlyFinal.trim();
      if (finalText) {
        const startMs = Math.max(0, this.phraseStartMs || nowMs - 1800);
        this.phraseStartMs = nowMs;
        this.onTranscriptLog?.({ engine: '浏览器听写', text: finalText });
        this.onCommit?.(finalText, startMs, nowMs);
        this.currentInterim = '';
        this.onPartial?.('');
        return;
      }
      if (!this.currentInterim && interim) this.phraseStartMs = nowMs;
      this.currentInterim = interim;
      if (interim) this.onTranscriptLog?.({ engine: '浏览器听写', text: interim.trim() });
      this.onPartial?.(interim);
    };

    rec.onerror = (e) => {
      const err = e.error;
      if (!err || err === 'no-speech' || err === 'aborted') return;
      console.warn('WebSpeech error:', err);
      if (err === 'audio-capture') {
        this.onMicConflict?.('audio-capture');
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
      if (!this.active || this.fatal) return;
      try {
        rec.start();
      } catch {
        // ignore rapid restart race
      }
    };

    return rec;
  }
}
