import { pinyin } from 'pinyin-pro';

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/;
const ALNUM_RE = /[a-zA-Z0-9]/;

const DIGIT_PINYIN = {
  '0': ['ling2'],
  '1': ['yi1', 'yao1'],
  '2': ['er4', 'liang3'],
  '3': ['san1'],
  '4': ['si4'],
  '5': ['wu3'],
  '6': ['liu4'],
  '7': ['qi1'],
  '8': ['ba1'],
  '9': ['jiu3'],
};

// Common Malaysian/Chinese spoken filler sounds that shouldn't penalize recitation
const FILLER_CHARS = new Set(['呃', '嗯', '啊', '哦', '噢', '诶', '欸']);

export const DEFAULT_MATCH_OPTIONS = {
  ignoreTones: true,       // Tone-lenient for natural recitation & homophones
  retroflexMerger: true,   // zh/ch/sh == z/c/s (大马华语平翘舌容错)
  nasalMerger: true,       // -in/-ing & -en/-eng (大马华语前后鼻音容错)
  nlMerger: false,         // n/l merger (可选：南/蓝容错)
  hfMerger: false,         // hu/f merger (可选)
};

/**
 * Normalize a single Pinyin syllable (with optional tone digit 1-5) into
 * Malaysian-Mandarin canonical phonetic form.
 */
export function normalizeMalaysianSyllable(rawSyllable, options = DEFAULT_MATCH_OPTIONS) {
  if (!rawSyllable) return '';
  const opts = { ...DEFAULT_MATCH_OPTIONS, ...options };
  let s = rawSyllable.trim().toLowerCase().replace(/u:|ü/g, 'v');

  let tone = '';
  const toneMatch = s.match(/([0-5])$/);
  if (toneMatch) {
    tone = toneMatch[1];
    s = s.slice(0, -1);
  }

  // Normalize ying/weng before nasal endings so 'ying' -> 'yin' and 'weng' -> 'wen'
  if (opts.retroflexMerger) {
    s = s.replace(/^zh/, 'z').replace(/^ch/, 'c').replace(/^sh/, 's');
  }

  if (opts.nasalMerger) {
    s = s.replace(/ing$/, 'in').replace(/eng$/, 'en');
  }

  if (opts.nlMerger) {
    s = s.replace(/^n/, 'l');
  }

  if (opts.hfMerger) {
    s = s.replace(/^hu/, 'f');
  }

  if (!opts.ignoreTones && tone && tone !== '0' && tone !== '5') {
    return `${s}${tone}`;
  }
  return s;
}

/**
 * Extract all plausible normalized readings for a character (handles Simplified,
 * Traditional from BlackBear-ASR, polyphones 多音字, and Arabic digits 0-9).
 */
export function getCharReadings(char, options = DEFAULT_MATCH_OPTIONS) {
  if (!char) return [];
  if (DIGIT_PINYIN[char]) {
    return [...new Set(DIGIT_PINYIN[char].map((p) => normalizeMalaysianSyllable(p, options)))];
  }
  if (CJK_RE.test(char)) {
    const rawList = pinyin(char, {
      toneType: 'num',
      multiple: true,
      type: 'array',
    });
    const readings = rawList
      .map((p) => normalizeMalaysianSyllable(p, options))
      .filter(Boolean);
    return [...new Set(readings)];
  }
  if (ALNUM_RE.test(char)) {
    return [char.toLowerCase()];
  }
  return [];
}

/**
 * Check whether a target token and a spoken token match exactly or phonetically.
 * Returns { matched: boolean, exact: boolean }
 */
export function compareTokens(targetToken, spokenToken, options = DEFAULT_MATCH_OPTIONS) {
  if (!targetToken || !spokenToken) return { matched: false, exact: false };
  if (targetToken.char.toLowerCase() === spokenToken.char.toLowerCase()) {
    return { matched: true, exact: true };
  }
  const targetReadings = targetToken.readings || getCharReadings(targetToken.char, options);
  const spokenReadings = spokenToken.readings || getCharReadings(spokenToken.char, options);

  for (const tr of targetReadings) {
    if (spokenReadings.includes(tr)) {
      return { matched: true, exact: false };
    }
  }
  return { matched: false, exact: false };
}

/**
 * Parse an article into structured layout nodes, recitable tokens, and sentences.
 */
export function parseArticle(text = '', options = DEFAULT_MATCH_OPTIONS) {
  const cleanText = text.replace(/\r\n/g, '\n');
  const tokens = [];
  const layoutNodes = [];
  const sentences = [];

  let sentenceIdx = 0;
  let currentSentenceChars = '';
  let sentenceStartToken = null;
  let i = 0;

  const flushSentence = () => {
    if (sentenceStartToken !== null && tokens.length > sentenceStartToken) {
      sentences.push({
        sentenceIdx,
        text: currentSentenceChars.trim(),
        startTokenIdx: sentenceStartToken,
        endTokenIdx: tokens.length - 1,
      });
      sentenceIdx += 1;
      currentSentenceChars = '';
      sentenceStartToken = null;
    } else {
      currentSentenceChars = '';
    }
  };

  while (i < cleanText.length) {
    const ch = cleanText[i];

    if (CJK_RE.test(ch) || /\d/.test(ch)) {
      const tokenIndex = tokens.length;
      if (sentenceStartToken === null) sentenceStartToken = tokenIndex;
      currentSentenceChars += ch;

      const displayPinyin = CJK_RE.test(ch)
        ? pinyin(ch, { toneType: 'symbol' })
        : ch;

      const token = {
        index: tokenIndex,
        char: ch,
        pinyin: displayPinyin,
        sentenceIdx,
        readings: getCharReadings(ch, options),
      };
      tokens.push(token);
      layoutNodes.push({ type: 'token', tokenIndex, char: ch });
      i += 1;
    } else if (/[a-zA-Z]/.test(ch)) {
      // Group consecutive Latin letters as one English word token
      let word = '';
      while (i < cleanText.length && /[a-zA-Z0-9']/.test(cleanText[i])) {
        word += cleanText[i];
        i += 1;
      }
      const tokenIndex = tokens.length;
      if (sentenceStartToken === null) sentenceStartToken = tokenIndex;
      currentSentenceChars += word + ' ';
      const token = {
        index: tokenIndex,
        char: word,
        pinyin: word.toLowerCase(),
        sentenceIdx,
        readings: [word.toLowerCase()],
      };
      tokens.push(token);
      layoutNodes.push({ type: 'token', tokenIndex, char: word });
    } else {
      currentSentenceChars += ch;
      layoutNodes.push({
        type: ch === '\n' ? 'newline' : 'punct',
        char: ch,
        afterTokenIndex: tokens.length - 1,
      });
      if (/[。！？!?；;\n]/.test(ch)) {
        flushSentence();
      }
      i += 1;
    }
  }
  flushSentence();

  // Group layoutNodes into visual paragraphs (split on one or more newlines)
  const paragraphs = [];
  let currentNodes = [];
  for (const node of layoutNodes) {
    if (node.type === 'newline') {
      if (currentNodes.length > 0) {
        paragraphs.push({
          paragraphIdx: paragraphs.length,
          nodes: currentNodes,
        });
        currentNodes = [];
      }
    } else {
      currentNodes.push(node);
    }
  }
  if (currentNodes.length > 0) {
    paragraphs.push({
      paragraphIdx: paragraphs.length,
      nodes: currentNodes,
    });
  }

  return { text: cleanText, tokens, layoutNodes, sentences, paragraphs };
}

/**
 * Tokenize raw ASR transcript output into spoken tokens (strips BlackBear's
 * '（沒有語音）' marker, punctuation, and pure filler sounds if isolated).
 */
export function tokenizeTranscript(transcript = '', options = DEFAULT_MATCH_OPTIONS) {
  if (!transcript) return [];
  const cleaned = transcript
    .replace(/（沒有語音）|\(沒有語音\)|（没有语音）|\(没有语音\)/g, '')
    .trim();
  if (!cleaned) return [];

  const result = [];
  let i = 0;
  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (CJK_RE.test(ch) || /\d/.test(ch)) {
      result.push({
        char: ch,
        isFiller: FILLER_CHARS.has(ch),
        readings: getCharReadings(ch, options),
      });
      i += 1;
    } else if (/[a-zA-Z]/.test(ch)) {
      let word = '';
      while (i < cleaned.length && /[a-zA-Z0-9']/.test(cleaned[i])) {
        word += cleaned[i];
        i += 1;
      }
      result.push({
        char: word,
        isFiller: false,
        readings: [word.toLowerCase()],
      });
    } else {
      i += 1;
    }
  }
  return result;
}

/**
 * Extract a shuffled list of hotwords/clauses from the article to help BlackBear-ASR
 * recognize uncommon literary words without leaking sentence order.
 */
export function extractHotwords(text = '', maxItems = 24) {
  const clauses = text
    .split(/[，。！？、；：“”‘’（）《》\s\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && s.length <= 6);

  const unique = [...new Set(clauses)];
  // Deterministic hash sort so order does not match the original text sequence
  unique.sort((a, b) => {
    const ha = [...a].reduce((acc, c) => (acc * 31 + c.charCodeAt(0)) % 9973, 7);
    const hb = [...b].reduce((acc, c) => (acc * 31 + c.charCodeAt(0)) % 9973, 7);
    return ha - hb;
  });

  return unique.slice(0, maxItems);
}

/**
 * Semi-global sequence alignment between an article window [winStart..winEnd)
 * and spoken tokens. Allows free start in [winStart..maxFreeStart] and free end
 * anywhere in the window so partial phrases align cleanly.
 */
function alignWindow(articleTokens, winStart, winEnd, spokenTokens, cursor, options) {
  const targetSlice = articleTokens.slice(winStart, winEnd);
  const n = targetSlice.length;
  const m = spokenTokens.length;
  if (n === 0 || m === 0) return null;

  const MATCH_EXACT = 4.2;
  const MATCH_PHONETIC = 3.8;
  const SUB_PENALTY = -1.6;
  const DEL_PENALTY = -1.8; // Skipped target char
  const INS_PENALTY = -0.7; // Extra spoken word / stutter
  const FILLER_INS_PENALTY = -0.1;

  // dp[i][j]: best score aligning targetSlice[0..i-1] with spokenTokens[0..j-1]
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(-1e9));
  const bt = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1)); // 1:diag, 2:up(del), 3:left(ins)

  const cursorOffset = Math.max(0, Math.min(n, cursor - winStart));
  const maxFreeStart = Math.min(n, cursorOffset + 6);

  // Free start at or near cursor (slight preference for starting right at cursorOffset)
  for (let i = 0; i <= maxFreeStart; i++) {
    const distFromCursor = i <= cursorOffset
      ? (cursorOffset - i) * 0.15 // small cost for backtracking
      : (i - cursorOffset) * 1.65; // jumping ahead of cursor costs deletion-like penalty
    dp[i][0] = -distFromCursor;
  }

  for (let j = 1; j <= m; j++) {
    const insCost = spokenTokens[j - 1].isFiller ? FILLER_INS_PENALTY : INS_PENALTY;
    dp[0][j] = dp[0][j - 1] + insCost;
    bt[0][j] = 3;
  }

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const tTok = targetSlice[i - 1];
      const sTok = spokenTokens[j - 1];
      const cmp = compareTokens(tTok, sTok, options);

      const diagScore = dp[i - 1][j - 1] + (cmp.matched ? (cmp.exact ? MATCH_EXACT : MATCH_PHONETIC) : SUB_PENALTY);
      const upScore = dp[i - 1][j] + DEL_PENALTY;
      const leftScore = dp[i][j - 1] + (sTok.isFiller ? FILLER_INS_PENALTY : INS_PENALTY);

      if (diagScore >= upScore && diagScore >= leftScore) {
        dp[i][j] = diagScore;
        bt[i][j] = 1;
      } else if (leftScore >= upScore) {
        dp[i][j] = leftScore;
        bt[i][j] = 3;
      } else {
        dp[i][j] = upScore;
        bt[i][j] = 2;
      }
    }
  }

  // Find best end row i at column m (all spoken tokens accounted for)
  let bestI = 0;
  let bestScore = -1e9;
  for (let i = 1; i <= n; i++) {
    if (dp[i][m] > bestScore) {
      bestScore = dp[i][m];
      bestI = i;
    }
  }

  if (bestScore <= 0.8) {
    return null;
  }

  // Backtrack from (bestI, m) until j === 0
  const ops = [];
  let i = bestI;
  let j = m;
  while (j > 0 && i > 0) {
    const move = bt[i][j];
    if (move === 1) {
      const tTok = targetSlice[i - 1];
      const sTok = spokenTokens[j - 1];
      const cmp = compareTokens(tTok, sTok, options);
      ops.push({
        type: cmp.matched ? 'match' : 'sub',
        exact: cmp.exact,
        targetIdx: winStart + i - 1,
        spokenIdx: j - 1,
        heardChar: sTok.char,
      });
      i -= 1;
      j -= 1;
    } else if (move === 2) {
      ops.push({
        type: 'del',
        targetIdx: winStart + i - 1,
        spokenIdx: j - 1,
      });
      i -= 1;
    } else {
      j -= 1;
    }
  }
  ops.reverse();

  const startTargetIdx = winStart + i;
  const endTargetIdx = winStart + bestI; // exclusive
  const matchedCount = ops.filter((o) => o.type === 'match').length;

  return {
    score: bestScore,
    startTargetIdx,
    endTargetIdx,
    matchedCount,
    ops,
  };
}

/**
 * Stateful tracker for an active recitation session.
 * Supports:
 *  - Authoritative phrase commits (`commitTranscript`)
 *  - Instant optimistic live preview (`computePreview`)
 *  - Natural self-correction backtracking
 *  - Peek Hints (`peekHint`) logged for parent review
 */
export class RecitationTracker {
  constructor(articleText, options = DEFAULT_MATCH_OPTIONS) {
    this.options = { ...DEFAULT_MATCH_OPTIONS, ...options };
    this.parsed = parseArticle(articleText, this.options);
    this.cursor = 0;
    this.peekEvents = [];
    this.states = this.parsed.tokens.map((tok) => ({
      index: tok.index,
      status: 'pending', // 'pending' | 'correct' | 'hinted' | 'missed' | 'wrong'
      exact: false,
      selfCorrected: false,
      heardChar: null,
      timestampMs: null,
    }));
  }

  updateOptions(newOptions) {
    this.options = { ...DEFAULT_MATCH_OPTIONS, ...newOptions };
    this.parsed = parseArticle(this.parsed.text, this.options);
  }

  /**
   * Commit a recognized phrase chunk and advance the cursor.
   */
  commitTranscript(transcript, chunkStartMs = 0, chunkEndMs = 0) {
    const spoken = tokenizeTranscript(transcript, this.options);
    if (spoken.length === 0 || this.cursor >= this.parsed.tokens.length) {
      return this.getSnapshot();
    }

    const total = this.parsed.tokens.length;
    const winStart = Math.max(0, this.cursor - 10);
    const winEnd = Math.min(total, this.cursor + spoken.length + 14);

    const alignment = alignWindow(
      this.parsed.tokens,
      winStart,
      winEnd,
      spoken,
      this.cursor,
      this.options
    );

    if (!alignment || alignment.matchedCount === 0) {
      return this.getSnapshot();
    }

    const skippedBeforeStart = Math.max(0, alignment.startTargetIdx - this.cursor);
    // Guard against stray 1-syllable noise jumping over unrevealed characters
    if (skippedBeforeStart > 0) {
      const remaining = total - alignment.startTargetIdx;
      const minRequiredMatches = Math.min(2, remaining);
      if (alignment.matchedCount < minRequiredMatches || skippedBeforeStart > 6) {
        return this.getSnapshot();
      }
    }

    const duration = Math.max(100, chunkEndMs - chunkStartMs);
    const spanCount = Math.max(1, alignment.endTargetIdx - Math.min(this.cursor, alignment.startTargetIdx));

    // Mark any characters jumped over between old cursor and alignment.startTargetIdx as 'missed'
    for (let idx = this.cursor; idx < alignment.startTargetIdx; idx++) {
      if (this.states[idx].status === 'pending') {
        const frac = (idx - this.cursor) / spanCount;
        this.states[idx] = {
          ...this.states[idx],
          status: 'missed',
          timestampMs: Math.round(chunkStartMs + frac * duration),
        };
      }
    }

    // Apply alignment operations
    for (const op of alignment.ops) {
      const st = this.states[op.targetIdx];
      const frac = spoken.length > 1 ? (op.spokenIdx / (spoken.length - 1)) : 0.5;
      const ts = Math.round(chunkStartMs + Math.max(0, Math.min(1, frac)) * duration);

      if (op.type === 'match') {
        // Don't overwrite 'hinted' status so parent still knows hint was used!
        if (st.status !== 'hinted') {
          const wasError = st.status === 'missed' || st.status === 'wrong';
          this.states[op.targetIdx] = {
            ...st,
            status: 'correct',
            exact: op.exact,
            selfCorrected: st.selfCorrected || wasError,
            heardChar: op.heardChar,
            timestampMs: st.timestampMs ?? ts,
          };
        } else if (st.timestampMs === null) {
          this.states[op.targetIdx] = { ...st, timestampMs: ts };
        }
      } else if (op.type === 'sub') {
        if (st.status === 'pending') {
          this.states[op.targetIdx] = {
            ...st,
            status: 'wrong',
            heardChar: op.heardChar,
            timestampMs: ts,
          };
        }
      } else if (op.type === 'del') {
        if (st.status === 'pending') {
          this.states[op.targetIdx] = {
            ...st,
            status: 'missed',
            timestampMs: ts,
          };
        }
      }
    }

    if (alignment.endTargetIdx > this.cursor) {
      this.cursor = alignment.endTargetIdx;
    }

    return this.getSnapshot();
  }

  /**
   * Non-mutating optimistic preview for live partial transcripts (<150ms Web Speech
   * or live streaming partial) so characters reveal smoothly mid-sentence.
   */
  computePreview(partialTranscript) {
    const previewIndices = new Set();
    const spoken = tokenizeTranscript(partialTranscript, this.options);
    if (spoken.length === 0 || this.cursor >= this.parsed.tokens.length) {
      return previewIndices;
    }

    const total = this.parsed.tokens.length;
    const winStart = Math.max(0, this.cursor - 4);
    const winEnd = Math.min(total, this.cursor + spoken.length + 8);

    const alignment = alignWindow(
      this.parsed.tokens,
      winStart,
      winEnd,
      spoken,
      this.cursor,
      this.options
    );

    if (!alignment || alignment.matchedCount === 0) {
      return previewIndices;
    }

    const skippedBeforeStart = Math.max(0, alignment.startTargetIdx - this.cursor);
    if (skippedBeforeStart > 2 && alignment.matchedCount < 2) {
      return previewIndices;
    }

    for (const op of alignment.ops) {
      if (op.type === 'match' && this.states[op.targetIdx].status === 'pending') {
        previewIndices.add(op.targetIdx);
      }
    }
    return previewIndices;
  }

  /**
   * Kid presses "Peek Hint" button: reveals next `count` characters (up to end of current sentence)
   * and logs the event for parent review.
   */
  peekHint(count = 3, timestampMs = 0) {
    if (this.cursor >= this.parsed.tokens.length) {
      return this.getSnapshot();
    }

    const startIdx = this.cursor;
    const currentSentence = this.parsed.tokens[startIdx].sentenceIdx;
    let revealed = 0;
    const hintedChars = [];

    while (this.cursor < this.parsed.tokens.length && revealed < count) {
      const tok = this.parsed.tokens[this.cursor];
      if (revealed > 0 && tok.sentenceIdx !== currentSentence) break;

      this.states[this.cursor] = {
        ...this.states[this.cursor],
        status: 'hinted',
        timestampMs,
      };
      hintedChars.push(tok.char);
      this.cursor += 1;
      revealed += 1;
    }

    this.peekEvents.push({
      startTokenIdx: startIdx,
      endTokenIdx: this.cursor - 1,
      text: hintedChars.join(''),
      timestampMs,
    });

    return this.getSnapshot();
  }

  /**
   * Second-opinion pass: align a full transcript from another engine (e.g. BlackBear-ASR)
   * and upgrade any missed/wrong/pending characters it heard correctly. Never downgrades,
   * never touches hinted characters. Returns number of characters upgraded.
   */
  applyVerification(transcript) {
    if (!transcript || !transcript.trim()) return 0;
    const verifier = new RecitationTracker(this.parsed.text, this.options);
    verifier.commitTranscript(transcript, 0, 0);
    let upgraded = 0;
    verifier.states.forEach((vs, idx) => {
      const st = this.states[idx];
      if (
        vs.status === 'correct' &&
        (st.status === 'missed' || st.status === 'wrong' || st.status === 'pending')
      ) {
        this.states[idx] = {
          ...st,
          status: 'correct',
          exact: vs.exact,
          heardChar: vs.heardChar,
          verified: true,
        };
        upgraded += 1;
      }
    });
    return upgraded;
  }

  /**
   * Finalize attempt when kid clicks "Finish": marks any remaining unrecited
   * characters after cursor as 'missed' and produces full Parent Review report.
   */
  finalize(endTimestampMs = 0) {
    for (let i = 0; i < this.states.length; i++) {
      if (this.states[i].status === 'pending') {
        this.states[i] = {
          ...this.states[i],
          status: 'missed',
          timestampMs: endTimestampMs,
        };
      }
    }
    this.cursor = this.parsed.tokens.length;
    return this.buildReport(endTimestampMs);
  }

  getSnapshot() {
    const total = this.states.length;
    const correct = this.states.filter((s) => s.status === 'correct').length;
    const hinted = this.states.filter((s) => s.status === 'hinted').length;
    const errors = this.states.filter((s) => s.status === 'missed' || s.status === 'wrong').length;

    return {
      cursor: this.cursor,
      total,
      correct,
      hinted,
      errors,
      isComplete: total > 0 && this.cursor >= total,
      progressPct: total > 0 ? Math.round((this.cursor / total) * 100) : 0,
      accuracyPct: total > 0 ? Math.round((correct / total) * 100) : 100,
      states: [...this.states],
      peekCount: this.peekEvents.length,
      peekEvents: [...this.peekEvents],
    };
  }

  buildReport(durationMs = 0) {
    const snap = this.getSnapshot();
    const sentenceReports = this.parsed.sentences.map((sent) => {
      const slice = this.states.slice(sent.startTokenIdx, sent.endTokenIdx + 1);
      const timestamps = slice.map((s) => s.timestampMs).filter((t) => t !== null);
      const startMs = timestamps.length > 0 ? Math.max(0, Math.min(...timestamps) - 900) : 0;
      const endMs = timestamps.length > 0 ? Math.max(...timestamps) + 1200 : Math.min(durationMs, 3000);

      const hasMistake = slice.some((s) => s.status === 'missed' || s.status === 'wrong');
      const hasHint = slice.some((s) => s.status === 'hinted');
      const wrongCount = slice.filter((s) => s.status === 'missed' || s.status === 'wrong').length;
      const hintCount = slice.filter((s) => s.status === 'hinted').length;

      return {
        ...sent,
        startMs,
        endMs: Math.max(startMs + 1500, endMs),
        hasIssue: hasMistake || hasHint,
        hasMistake,
        hasHint,
        wrongCount,
        hintCount,
      };
    });

    return {
      ...snap,
      durationMs,
      sentences: sentenceReports,
      flaggedSentences: sentenceReports.filter((s) => s.hasIssue),
    };
  }
}
