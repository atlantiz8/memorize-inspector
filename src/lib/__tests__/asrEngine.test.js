import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { WebSpeechSession } from '../asrEngine';
import { RecitationTracker } from '../aligner';

const YOUZIYIN = '慈母手中线，游子身上衣。\n临行密密缝，意恐迟迟归。\n谁言寸草心，报得三春晖。';
// What Android Chrome 158 on an Honor NDL-L09 heard during a real recitation (2026-12-05):
// one utterance, interim results only, never finalised.
const TABLET_HEARD = '喂慈母手中线游子身上衣菱形秘密缝意恐迟迟归谁言寸草心报得三春晖';

class FakeRecognition {
  constructor() {
    FakeRecognition.last = this;
  }
  start() {}
  stop() {}
  abort() {}
  emit(results, resultIndex = 0) {
    const list = results.map(([text, isFinal]) => Object.assign([{ transcript: text }], { isFinal }));
    this.onresult({ resultIndex, results: list });
  }
}

function startSession(userAgent) {
  vi.stubGlobal('navigator', { userAgent });
  vi.stubGlobal('window', { webkitSpeechRecognition: FakeRecognition });
  const tracker = new RecitationTracker(YOUZIYIN);
  let snapshot = tracker.getSnapshot();
  const session = new WebSpeechSession({
    getElapsedMs: () => 0,
    onCommit: (text, startMs, endMs) => {
      snapshot = tracker.commitTranscript(text, startMs, endMs);
    },
  });
  session.start();
  return { rec: FakeRecognition.last, session, progress: () => snapshot };
}

describe('WebSpeechSession on Android Chrome', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('uses one-utterance sessions on Android and continuous mode elsewhere', () => {
    expect(startSession('Mozilla/5.0 (Linux; Android 16; NDL-L09)').rec.continuous).toBe(false);
    expect(startSession('Mozilla/5.0 (Windows NT 10.0; Win64; x64)').rec.continuous).toBe(true);
  });

  it('reveals characters while an utterance grows without ever being finalised', () => {
    const { rec, progress } = startSession('Mozilla/5.0 (Linux; Android 16; NDL-L09)');
    const seen = [];
    for (let n = 1; n <= TABLET_HEARD.length; n++) {
      rec.emit([[TABLET_HEARD.slice(0, n), false]]);
      seen.push(progress().correct);
    }
    expect(seen[13]).toBeGreaterThan(0);
    expect(progress().correct).toBeGreaterThanOrEqual(26);

    vi.advanceTimersByTime(1500);
    expect(progress().correct).toBe(30);
    expect(progress().isComplete).toBe(true);
  });

  it('does not count a phrase twice when Chrome finalises text already committed', () => {
    const { rec, progress } = startSession('Mozilla/5.0 (Linux; Android 16; NDL-L09)');
    rec.emit([['慈母手中线游', false]]);
    rec.emit([['慈母手中线游子身上衣', true]]);
    rec.emit([['临行密密缝', true]]);
    expect(progress().correct).toBe(15);
    expect(progress().errors).toBe(0);
  });

  it('counts the phrase still in progress when the recitation is submitted', () => {
    const { rec, session, progress } = startSession('Mozilla/5.0 (Linux; Android 16; NDL-L09)');
    rec.emit([['慈母手中线', false]]);
    session.stop();
    expect(progress().correct).toBe(5);
  });
});
