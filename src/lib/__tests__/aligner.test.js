import { describe, it, expect } from 'vitest';
import {
  normalizeMalaysianSyllable,
  compareTokens,
  parseArticle,
  RecitationTracker,
} from '../aligner';

describe('Malaysian Mandarin Phonetic Alignment Engine', () => {
  it('normalizes retroflex (zh/ch/sh -> z/c/s) and nasal (-ing/-in, -eng/-en) mergers', () => {
    expect(normalizeMalaysianSyllable('shi4')).toBe('si');
    expect(normalizeMalaysianSyllable('zhi1')).toBe('zi');
    expect(normalizeMalaysianSyllable('chi1')).toBe('ci');
    expect(normalizeMalaysianSyllable('xing1')).toBe('xin');
    expect(normalizeMalaysianSyllable('zheng1')).toBe('zen');
    expect(normalizeMalaysianSyllable('feng1')).toBe('fen');
  });

  it('matches Malaysian Chinese STT homophones 100% accurately without false errors', () => {
    const tracker = new RecitationTracker('老师说知识就是力量。');
    // Typical STT output when Malaysian Mandarin merges sh->s and zh->z
    const snap = tracker.commitTranscript('老思说姿四就四力量', 0, 2800);

    expect(snap.isComplete).toBe(true);
    expect(snap.correct).toBe(9);
    expect(snap.errors).toBe(0);
    expect(snap.accuracyPct).toBe(100);
  });

  it('matches Traditional Chinese output from BlackBear-ASR against Simplified Chinese articles', () => {
    const tracker = new RecitationTracker('慈母手中线，游子身上衣。\n谁言寸草心，报得三春晖。');
    tracker.commitTranscript('慈母手中線，遊子身上衣', 0, 3000);
    // Also includes Malaysian -in/-ing merger ('星' for '心') and Arabic digit '3' for '三'
    const snap = tracker.commitTranscript('誰言寸草星，報得3春暉', 3200, 6500);

    expect(snap.isComplete).toBe(true);
    expect(snap.errors).toBe(0);
    expect(snap.accuracyPct).toBe(100);
  });

  it('detects skipped words and allows natural self-correction when the child repeats the clause', () => {
    const tracker = new RecitationTracker('床前明月光，疑是地上霜。');

    // Kid accidentally skips '明' on first try
    let snap = tracker.commitTranscript('床前月光', 0, 1800);
    expect(snap.states[2].status).toBe('missed'); // '明' flagged missed
    expect(snap.cursor).toBe(5);

    // Kid realizes and repeats '明月光疑是地上霜'
    snap = tracker.commitTranscript('明月光疑是地上霜', 2000, 5000);
    expect(snap.states[2].status).toBe('correct');
    expect(snap.states[2].selfCorrected).toBe(true);
    expect(snap.isComplete).toBe(true);
    expect(snap.errors).toBe(0);
  });

  it('logs Peek Hints permanently even after the child reads the hinted words aloud', () => {
    const tracker = new RecitationTracker('明日复明日，明日何其多。');
    tracker.commitTranscript('明日复明日', 0, 2000);

    // Kid gets stuck and peeks 3 characters ('明日何')
    tracker.peekHint(3, 2500);
    // Kid then reads '明日何其多' aloud
    const snap = tracker.commitTranscript('明日何其多', 2700, 4800);

    expect(snap.isComplete).toBe(true);
    expect(snap.peekCount).toBe(1);
    expect(snap.hinted).toBe(3);
    expect(snap.correct).toBe(7);

    const report = tracker.finalize(4800);
    expect(report.flaggedSentences.length).toBe(1);
    expect(report.flaggedSentences[0].hasHint).toBe(true);
  });

  it('upgrades browser-missed characters using a BlackBear second-opinion transcript', () => {
    const tracker = new RecitationTracker('床前明月光，疑是地上霜。');
    tracker.commitTranscript('床前月光疑是地上霜', 0, 3000);
    expect(tracker.getSnapshot().errors).toBe(1);

    const fixed = tracker.applyVerification('床前明月光疑是地上霜');
    expect(fixed).toBe(1);
    const report = tracker.finalize(3000);
    expect(report.errors).toBe(0);
    expect(report.accuracyPct).toBe(100);
  });

  it('ignores BlackBear-ASR no-speech marker cleanly', () => {
    const parsed = parseArticle('春眠不觉晓');
    expect(parsed.tokens.length).toBe(5);
    const tracker = new RecitationTracker('春眠不觉晓');
    const snap = tracker.commitTranscript('（沒有語音）', 0, 1000);
    expect(snap.cursor).toBe(0);
  });
});
