const TARGET_SAMPLE_RATE = 16000;

/**
 * Encode Float32 PCM samples (-1..1) at 16kHz mono into a standard 16-bit WAV Blob.
 */
export function encodeWavFromFloat32(samples, sampleRate = TARGET_SAMPLE_RATE) {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // PCM format = 1
  view.setUint16(22, 1, true);  // Mono = 1 channel
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true);  // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function downsampleTo16k(inputBuffer, inputSampleRate) {
  if (inputSampleRate === TARGET_SAMPLE_RATE) {
    return new Float32Array(inputBuffer);
  }
  const ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  const newLength = Math.round(inputBuffer.length / ratio);
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < inputBuffer.length; i++) {
      accum += inputBuffer[i];
      count += 1;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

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
 * Dual-purpose recorder:
 * 1) Records full-session compressed audio for Parent Mistake Clip Replay
 * 2) Runs live VAD at 16kHz to emit phrase WAV chunks for BlackBear-ASR
 */
export class SessionAudioController {
  constructor({ onVadChunk, onVolume }) {
    this.onVadChunk = onVadChunk;
    this.onVolume = onVolume;
    this.stream = null;
    this.mediaRecorder = null;
    this.recordedParts = [];
    this.audioCtx = null;
    this.processorNode = null;
    this.sourceNode = null;
    this.startedAt = 0;
    this.active = false;

    // VAD state (at 16kHz)
    this.preRollSamples = []; // keep ~300ms pre-speech so initial consonants aren't clipped
    this.speechChunks = [];
    this.speechSampleCount = 0;
    this.isSpeaking = false;
    this.silenceMs = 0;
    this.chunkSpeechStartMs = 0;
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
    this.allPcmChunks = [];
    this.allPcmLength = 0;

    const mimeType = pickSupportedMimeType();
    this.mediaRecorder = mimeType
      ? new MediaRecorder(this.stream, { mimeType })
      : new MediaRecorder(this.stream);

    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        this.recordedParts.push(e.data);
      }
    };
    this.mediaRecorder.start(500);

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.audioCtx = new AudioCtx();
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }
    const nativeRate = this.audioCtx.sampleRate;
    this.sourceNode = this.audioCtx.createMediaStreamSource(this.stream);

    // ScriptProcessorNode has universal Safari/Chrome/Mobile support without external worklet file URLs
    this.processorNode = this.audioCtx.createScriptProcessor(4096, 1, 1);
    this.processorNode.onaudioprocess = (event) => {
      if (!this.active) return;
      const input = event.inputBuffer.getChannelData(0);

      // Compute RMS volume
      let sumSq = 0;
      for (let i = 0; i < input.length; i++) {
        sumSq += input[i] * input[i];
      }
      const rms = Math.sqrt(sumSq / input.length);
      if (this.onVolume) {
        this.onVolume(Math.min(1, rms * 5.5));
      }

      const pcm16k = downsampleTo16k(input, nativeRate);
      // Keep the full 16kHz session for one-shot BlackBear verification after finishing
      this.allPcmChunks.push(pcm16k);
      this.allPcmLength += pcm16k.length;
      const frameMs = (pcm16k.length / TARGET_SAMPLE_RATE) * 1000;
      const nowElapsedMs = Math.round(performance.now() - this.startedAt);

      const SPEECH_THRESHOLD = 0.012;
      const MIN_SPEECH_SAMPLES = Math.round(TARGET_SAMPLE_RATE * 0.85); // >= 0.85s
      const MAX_SPEECH_SAMPLES = Math.round(TARGET_SAMPLE_RATE * 4.8); // cut every ~4.8s max for snappy tablet reveal
      const PAUSE_CUT_MS = 480; // natural clause pause

      if (rms >= SPEECH_THRESHOLD) {
        if (!this.isSpeaking) {
          this.isSpeaking = true;
          this.silenceMs = 0;
          this.chunkSpeechStartMs = Math.max(0, nowElapsedMs - 320);
          // Prepend pre-roll buffer
          for (const pre of this.preRollSamples) {
            this.speechChunks.push(pre);
            this.speechSampleCount += pre.length;
          }
          this.preRollSamples = [];
        } else {
          this.silenceMs = 0;
        }
        this.speechChunks.push(pcm16k);
        this.speechSampleCount += pcm16k.length;

        if (this.speechSampleCount >= MAX_SPEECH_SAMPLES) {
          this._emitCurrentSpeechChunk(nowElapsedMs);
        }
      } else if (this.isSpeaking) {
        this.silenceMs += frameMs;
        this.speechChunks.push(pcm16k);
        this.speechSampleCount += pcm16k.length;

        if (this.silenceMs >= PAUSE_CUT_MS && this.speechSampleCount >= MIN_SPEECH_SAMPLES) {
          this._emitCurrentSpeechChunk(nowElapsedMs);
        } else if (this.silenceMs >= 1400) {
          // Very short noise blip followed by long silence: discard or emit if >0.5s
          if (this.speechSampleCount >= TARGET_SAMPLE_RATE * 0.55) {
            this._emitCurrentSpeechChunk(nowElapsedMs);
          } else {
            this._resetVadState();
          }
        }
      } else {
        // Maintain ~300ms rolling pre-buffer while silent
        this.preRollSamples.push(pcm16k);
        let totalPre = this.preRollSamples.reduce((acc, a) => acc + a.length, 0);
        const maxPre = Math.round(TARGET_SAMPLE_RATE * 0.32);
        while (totalPre > maxPre && this.preRollSamples.length > 1) {
          totalPre -= this.preRollSamples[0].length;
          this.preRollSamples.shift();
        }
      }
    };

    this.silentGain = this.audioCtx.createGain();
    this.silentGain.gain.value = 0;
    this.sourceNode.connect(this.processorNode);
    this.processorNode.connect(this.silentGain);
    this.silentGain.connect(this.audioCtx.destination);
  }

  getFullPcm16k() {
    const merged = new Float32Array(this.allPcmLength || 0);
    let offset = 0;
    for (const c of this.allPcmChunks || []) {
      merged.set(c, offset);
      offset += c.length;
    }
    return merged;
  }

  getElapsedMs() {
    if (!this.startedAt) return 0;
    return Math.round(performance.now() - this.startedAt);
  }

  _emitCurrentSpeechChunk(endElapsedMs) {
    if (this.speechSampleCount === 0) return;
    const merged = new Float32Array(this.speechSampleCount);
    let offset = 0;
    for (const c of this.speechChunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    const startMs = this.chunkSpeechStartMs;
    this._resetVadState();

    if (this.onVadChunk) {
      const wavBlob = encodeWavFromFloat32(merged, TARGET_SAMPLE_RATE);
      this.onVadChunk({
        wavBlob,
        startMs,
        endMs: endElapsedMs,
      });
    }
  }

  _resetVadState() {
    this.speechChunks = [];
    this.speechSampleCount = 0;
    this.isSpeaking = false;
    this.silenceMs = 0;
  }

  async stop() {
    if (!this.active) return null;
    this.active = false;
    const endElapsedMs = this.getElapsedMs();

    // Flush any trailing speech > 0.35s so the last phrase is captured!
    if (this.speechSampleCount >= TARGET_SAMPLE_RATE * 0.35) {
      this._emitCurrentSpeechChunk(endElapsedMs);
    } else {
      this._resetVadState();
    }

    const fullAudioBlob = await new Promise((resolve) => {
      if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') {
        resolve(new Blob(this.recordedParts, { type: 'audio/webm' }));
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

    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
    }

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
