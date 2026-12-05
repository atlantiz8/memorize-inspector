function pickSupportedMimeType() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const t of candidates) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return '';
}

/**
 * Records the whole session for Parent Mistake Clip Replay and reports mic volume.
 */
export class SessionAudioController {
  constructor({ onVolume }) {
    this.onVolume = onVolume;
    this.stream = null;
    this.mediaRecorder = null;
    this.recordedParts = [];
    this.audioCtx = null;
    this.processorNode = null;
    this.sourceNode = null;
    this.startedAt = 0;
    this.active = false;
    this.micReleased = false;
  }

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });

    this.startedAt = performance.now();
    this.active = true;
    this.recordedParts = [];

    const mimeType = pickSupportedMimeType();
    this.mediaRecorder = mimeType
      ? new MediaRecorder(this.stream, { mimeType })
      : new MediaRecorder(this.stream);
    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.recordedParts.push(e.data);
    };
    this.mediaRecorder.start(500);

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.audioCtx = new AudioCtx();
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }
    this.sourceNode = this.audioCtx.createMediaStreamSource(this.stream);

    // ScriptProcessorNode works on Safari/Chrome/mobile without a separate worklet file
    this.processorNode = this.audioCtx.createScriptProcessor(4096, 1, 1);
    this.processorNode.onaudioprocess = (event) => {
      if (!this.active) return;
      const input = event.inputBuffer.getChannelData(0);
      let sumSq = 0;
      for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
      const rms = Math.sqrt(sumSq / input.length);
      this.onVolume?.(Math.min(1, rms * 5.5));
    };

    this.silentGain = this.audioCtx.createGain();
    this.silentGain.gain.value = 0;
    this.sourceNode.connect(this.processorNode);
    this.processorNode.connect(this.silentGain);
    this.silentGain.connect(this.audioCtx.destination);
  }

  /**
   * Give the microphone to the browser's SpeechRecognition (Android Chrome cannot
   * share it). Audio recorded so far is kept for parent replay.
   */
  releaseMic() {
    if (this.micReleased) return;
    this.micReleased = true;
    try {
      if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
        this.mediaRecorder.stop();
      }
      if (this.processorNode) {
        this.processorNode.onaudioprocess = null;
        this.processorNode.disconnect();
      }
      if (this.sourceNode) this.sourceNode.disconnect();
    } catch {
      // ignore
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.onVolume?.(0);
  }

  getElapsedMs() {
    if (!this.startedAt) return 0;
    return Math.round(performance.now() - this.startedAt);
  }

  async stop() {
    if (!this.active) return null;
    this.active = false;
    const endElapsedMs = this.getElapsedMs();

    const fullAudioBlob = await new Promise((resolve) => {
      if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') {
        resolve(new Blob(this.recordedParts, { type: this.mediaRecorder?.mimeType || 'audio/webm' }));
        return;
      }
      this.mediaRecorder.onstop = () => {
        const type = this.mediaRecorder.mimeType || 'audio/webm';
        resolve(new Blob(this.recordedParts, { type }));
      };
      this.mediaRecorder.stop();
    });

    try {
      if (this.processorNode) this.processorNode.disconnect();
      if (this.sourceNode) this.sourceNode.disconnect();
      if (this.audioCtx && this.audioCtx.state !== 'closed') {
        await this.audioCtx.close();
      }
    } catch {
      // ignore cleanup errors
    }
    this.stream?.getTracks().forEach((t) => t.stop());

    return {
      audioBlob: fullAudioBlob,
      durationMs: endElapsedMs,
    };
  }
}

/**
 * Helper to play a specific [startMs, endMs] audio slice from a recorded session Blob.
 */
export class SnippetAudioPlayer {
  constructor() {
    this.audio = null;
    this.objectUrl = null;
    this.rafId = null;
    this.currentBlob = null;
  }

  _ensureAudio(blob) {
    if (this.currentBlob !== blob || !this.audio) {
      this.dispose();
      this.currentBlob = blob;
      this.objectUrl = URL.createObjectURL(blob);
      this.audio = new Audio(this.objectUrl);
    }
  }

  async playRange(blob, startMs, endMs, onFinish) {
    if (!blob) return;
    this.stop();
    this._ensureAudio(blob);

    const startSec = Math.max(0, startMs / 1000);
    const endSec = Math.max(startSec + 1.2, endMs / 1000);

    if (this.audio.readyState < 1) {
      await new Promise((resolve) => {
        this.audio.addEventListener('loadedmetadata', resolve, { once: true });
        setTimeout(resolve, 600);
      });
    }
    this.audio.currentTime = startSec;
    await this.audio.play();

    const checkTime = () => {
      if (!this.audio || this.audio.paused) {
        if (onFinish) onFinish();
        return;
      }
      if (this.audio.currentTime >= endSec) {
        this.audio.pause();
        if (onFinish) onFinish();
        return;
      }
      this.rafId = requestAnimationFrame(checkTime);
    };
    this.rafId = requestAnimationFrame(checkTime);
  }

  stop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.audio && !this.audio.paused) {
      this.audio.pause();
    }
  }

  dispose() {
    this.stop();
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    this.audio = null;
    this.currentBlob = null;
  }
}
