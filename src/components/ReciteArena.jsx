import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Mic,
  Square,
  Eye,
  EyeOff,
  Lightbulb,
  RotateCcw,
  CheckCircle2,
  Volume2,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import { RecitationTracker, extractHotwords } from '../lib/aligner';
import { SessionAudioController } from '../lib/audioRecorder';
import {
  AsrSessionOrchestrator,
  verifyFullRecordingWithBlackBear,
  isBlackBearQuotaCoolingDown,
} from '../lib/asrEngine';

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function ReciteArena({ article, settings, onCompleteAttempt, onOpenSettings }) {
  const [phase, setPhase] = useState('idle'); // 'idle' | 'reciting' | 'finishing'
  const [studyVisible, setStudyVisible] = useState(true);
  const [snapshot, setSnapshot] = useState(null);
  const [previewIndices, setPreviewIndices] = useState(() => new Set());
  const [elapsedMs, setElapsedMs] = useState(0);
  const [volume, setVolume] = useState(0);
  const [asrStatus, setAsrStatus] = useState({ level: 'idle', message: '准备就绪' });
  const [lastHeard, setLastHeard] = useState(null);
  const [errorBanner, setErrorBanner] = useState('');

  const trackerRef = useRef(null);
  const audioCtrlRef = useRef(null);
  const asrRef = useRef(null);
  const timerRef = useRef(null);
  const activeCursorElRef = useRef(null);

  // Initialize or reset tracker when article or matchOptions change
  const initTracker = useCallback(() => {
    const t = new RecitationTracker(article.content, settings.matchOptions);
    trackerRef.current = t;
    setSnapshot(t.getSnapshot());
    setPreviewIndices(new Set());
    setElapsedMs(0);
    setLastHeard(null);
    setErrorBanner('');
  }, [article, settings.matchOptions]);

  useEffect(() => {
    initTracker();
    setPhase('idle');
    setStudyVisible(true);
  }, [initTracker]);

  // Keep active cursor scrolled comfortably in view during long articles
  useEffect(() => {
    if (phase === 'reciting' && activeCursorElRef.current) {
      activeCursorElRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [snapshot?.cursor, phase]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      audioCtrlRef.current?.stop();
      asrRef.current?.stopAndFlush();
    };
  }, []);

  const finishRecitation = useCallback(async () => {
    if (phase !== 'reciting') return;
    setPhase('finishing');
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    setAsrStatus({ level: 'processing', message: '正在等待最后一句语音核对完成…' });

    // 1. Stop mic & flush trailing VAD WAV chunk into ASR queue
    const recorded = await audioCtrlRef.current?.stop();
    // 2. Wait for any in-flight BlackBear-ASR requests to settle
    await asrRef.current?.stopAndFlush();

    const durationMs = recorded?.durationMs || elapsedMs;

    // 3. Hybrid: one-shot BlackBear second opinion on the whole recording (few GPU calls)
    let verifyNote = '';
    const orchestrator = asrRef.current;
    if (
      settings.asrMode === 'hybrid' &&
      orchestrator?.webSpeechRunning &&
      !orchestrator?.blackBearFallbackTriggered &&
      !isBlackBearQuotaCoolingDown() &&
      trackerRef.current.getSnapshot().errors > 0
    ) {
      try {
        const pcm = audioCtrlRef.current?.getFullPcm16k();
        const text = await verifyFullRecordingWithBlackBear(
          pcm,
          settings,
          extractHotwords(article.content),
          (i, n) =>
            setAsrStatus({
              level: 'processing',
              message: `BlackBear 正在复核整段录音 (${i}/${n})…`,
            })
        );
        const fixed = trackerRef.current.applyVerification(text);
        verifyNote = fixed > 0 ? `BlackBear 复核纠正 ${fixed} 字` : 'BlackBear 复核完成';
      } catch {
        verifyNote = 'BlackBear 复核暂不可用（以浏览器判断为准）';
      }
    }

    const report = trackerRef.current.finalize(durationMs);
    report.verifyNote = verifyNote;

    setPhase('idle');
    setVolume(0);
    setPreviewIndices(new Set());

    onCompleteAttempt?.({
      id: `attempt-${Date.now()}`,
      articleId: article.id,
      articleTitle: article.title,
      articleContent: article.content,
      createdAt: new Date().toISOString(),
      asrMode: settings.asrMode,
      audioBlob: recorded?.audioBlob || null,
      report,
    });
  }, [phase, elapsedMs, article, settings, onCompleteAttempt]);

  // Auto-finish when all characters have been recited!
  useEffect(() => {
    if (phase === 'reciting' && snapshot?.isComplete) {
      const id = setTimeout(() => {
        finishRecitation();
      }, 650);
      return () => clearTimeout(id);
    }
  }, [phase, snapshot?.isComplete, finishRecitation]);

  const startRecitation = async () => {
    setErrorBanner('');
    const tracker = new RecitationTracker(article.content, settings.matchOptions);
    trackerRef.current = tracker;
    setSnapshot(tracker.getSnapshot());
    setPreviewIndices(new Set());
    setLastHeard(null);
    setElapsedMs(0);

    const hotwords = extractHotwords(article.content);

    let audioCtrl;
    const asr = new AsrSessionOrchestrator({
      settings,
      hotwords,
      getElapsedMs: () => audioCtrl?.getElapsedMs() || 0,
      onCommit: (text, startMs, endMs) => {
        const nextSnap = tracker.commitTranscript(text, startMs, endMs);
        setSnapshot(nextSnap);
      },
      onPartial: (partialText) => {
        if (!partialText) {
          setPreviewIndices(new Set());
          return;
        }
        setPreviewIndices(tracker.computePreview(partialText));
      },
      onStatusChange: (st) => setAsrStatus(st),
      onTranscriptLog: (entry) => setLastHeard(entry),
    });

    audioCtrl = new SessionAudioController({
      onVolume: (v) => setVolume(v),
      onVadChunk: (chunk) => asr.handleVadChunk(chunk),
    });

    try {
      await audioCtrl.start();
      asr.start();
      audioCtrlRef.current = audioCtrl;
      asrRef.current = asr;
      setPhase('reciting');
      setStudyVisible(false);

      timerRef.current = setInterval(() => {
        setElapsedMs(audioCtrl.getElapsedMs());
      }, 250);
    } catch (err) {
      setErrorBanner(
        `无法开启麦克风：${err?.message || '请允许浏览器麦克风权限后重试。'}`
      );
    }
  };

  const handlePeekHint = useCallback(() => {
    if (phase !== 'reciting' || !trackerRef.current) return;
    const nowMs = audioCtrlRef.current?.getElapsedMs() || elapsedMs;
    const nextSnap = trackerRef.current.peekHint(settings.peekCharCount || 3, nowMs);
    setSnapshot(nextSnap);
  }, [phase, elapsedMs, settings.peekCharCount]);

  // Spacebar shortcut for Peek Hint while reciting
  useEffect(() => {
    if (phase !== 'reciting') return;
    const onKeyDown = (e) => {
      if (e.code === 'Space' && e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA') {
        e.preventDefault();
        handlePeekHint();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, handlePeekHint]);

  const parsed = trackerRef.current?.parsed;
  const states = snapshot?.states || [];
  const cursor = snapshot?.cursor || 0;

  const engineBadgeLabel = {
    hybrid: '🐻 BlackBear + 大马华语即时',
    'blackbear-hf': '🐻 BlackBear-ASR (HF)',
    'blackbear-self': '🖥️ BlackBear-ASR (自建)',
    webspeech: '⚡ 浏览器大马华语',
  }[settings.asrMode] || '🐻 BlackBear-ASR';

  return (
    <div className="space-y-4">
      {/* Top Article Header & Live Telemetry Bar */}
      <div className="bg-white rounded-2xl shadow-sm border border-stone-200/80 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                {article.category || '每日背诵'}
              </span>
              <button
                type="button"
                onClick={onOpenSettings}
                className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-700 transition cursor-pointer"
                title="点击调整语音引擎与大马华语容错设置"
              >
                {engineBadgeLabel}
              </button>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1.5 font-serif-sc">
              {article.title}
            </h2>
          </div>

          {phase === 'idle' ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStudyVisible((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium border border-stone-200 bg-stone-50 hover:bg-stone-100 text-slate-700 transition cursor-pointer"
              >
                {studyVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                {studyVisible ? '遮住试背' : '显示原文熟读'}
              </button>
              <button
                type="button"
                onClick={startRecitation}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm sm:text-base font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm shadow-emerald-600/20 transition cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                开始背诵
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handlePeekHint}
                disabled={phase !== 'reciting'}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 transition cursor-pointer disabled:opacity-50"
                title="卡壳了？点击或按空格键偷看下几个字（会记录在报告中）"
              >
                <Lightbulb className="w-4 h-4 text-amber-600" />
                提示下 {settings.peekCharCount || 3} 字
                <span className="text-xs opacity-75 hidden sm:inline">[空格]</span>
              </button>

              <button
                type="button"
                onClick={finishRecitation}
                disabled={phase === 'finishing'}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-sm transition cursor-pointer disabled:opacity-60"
              >
                <Square className="w-4 h-4 fill-current" />
                {phase === 'finishing' ? '正在生成报告…' : '背完了 · 交卷'}
              </button>
            </div>
          )}
        </div>

        {errorBanner && (
          <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{errorBanner}</span>
          </div>
        )}

        {/* Active Recording Status & Progress Strip */}
        {phase !== 'idle' && (
          <div className="rounded-xl bg-slate-900 text-white p-3.5 mb-5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm">
              <div className="flex items-center gap-2.5">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
                </span>
                <span className="font-semibold text-emerald-300">{formatDuration(elapsedMs)}</span>
                {/* Live Mic Level Meter */}
                <div className="flex items-center gap-1 h-4 px-1.5 bg-slate-800 rounded-md" title="麦克风音量">
                  <Volume2 className="w-3.5 h-3.5 text-slate-400" />
                  <div className="w-16 h-1.5 bg-slate-700 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all duration-75"
                      style={{ width: `${Math.max(6, Math.round(volume * 100))}%` }}
                    />
                  </div>
                </div>
                <span className="text-slate-300 truncate max-w-[260px] sm:max-w-md">
                  {asrStatus.message}
                </span>
              </div>

              <div className="flex items-center gap-3 font-medium">
                <span className="text-emerald-300">
                  进度 {snapshot?.cursor || 0} / {snapshot?.total || 0} 字 ({snapshot?.progressPct || 0}%)
                </span>
                <span className="text-amber-300">提示 {snapshot?.peekCount || 0} 次</span>
              </div>
            </div>

            {/* Progress bar */}
            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-emerald-400 to-teal-300 transition-all duration-300"
                style={{ width: `${snapshot?.progressPct || 0}%` }}
              />
            </div>

            {lastHeard && (
              <div className="text-xs text-slate-400 flex items-center gap-1.5 truncate">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="text-slate-500">[{lastHeard.engine}] 刚听到：</span>
                <span className="text-slate-200 truncate">{lastHeard.text}</span>
              </div>
            )}
          </div>
        )}

        {/* Main Article Character Grid (Grouped by Paragraph) */}
        <div className="rounded-2xl bg-amber-50/35 border border-amber-200/60 p-4 sm:p-7 min-h-[240px] space-y-5">
          {(() => {
            const paragraphs = parsed?.paragraphs || [];
            const isMultiProse =
              paragraphs.length >= 2 &&
              paragraphs.some((p) => p.nodes.filter((n) => n.type === 'token').length >= 22);

            return paragraphs.map((para) => (
              <div
                key={`para-${para.paragraphIdx}`}
                className={`${
                  isMultiProse
                    ? 'pb-4 border-b border-amber-200/50 last:border-b-0 last:pb-0'
                    : ''
                }`}
              >
                {isMultiProse && (
                  <div className="mb-2">
                    <span className="text-[11px] font-sans font-semibold px-2 py-0.5 rounded-md bg-amber-100/90 text-amber-800">
                      第 {para.paragraphIdx + 1} 段
                    </span>
                  </div>
                )}

                <div className="leading-loose flex flex-wrap items-end gap-y-2.5 gap-x-1 font-serif-sc">
                  {isMultiProse && (
                    <span
                      className="inline-block w-8 sm:w-10 shrink-0 select-none"
                      aria-hidden="true"
                    />
                  )}

                  {para.nodes.map((node, idx) => {
                    if (node.type === 'punct') {
                      return (
                        <span
                          key={`p-${para.paragraphIdx}-${idx}`}
                          className="inline-flex items-center justify-center text-lg sm:text-2xl text-stone-400 px-0.5 select-none"
                        >
                          {node.char}
                        </span>
                      );
                    }

                    const tIdx = node.tokenIndex;
                    const tok = parsed.tokens[tIdx];
                    const st = states[tIdx] || { status: 'pending' };
                    const isCurrentCursor = phase === 'reciting' && tIdx === cursor;
                    const isPreview =
                      phase === 'reciting' && st.status === 'pending' && previewIndices.has(tIdx);

                    if (phase === 'idle') {
                      return (
                        <span
                          key={`tok-${tIdx}`}
                          className={`inline-flex flex-col items-center justify-center min-w-[2.1rem] sm:min-w-[2.45rem] h-9 sm:h-11 px-1 rounded-lg border text-lg sm:text-2xl font-medium transition select-none ${
                            studyVisible
                              ? 'bg-white border-stone-200/80 text-slate-800'
                              : 'bg-stone-200/60 border-stone-300/70 text-transparent'
                          }`}
                        >
                          {studyVisible ? node.char : '□'}
                        </span>
                      );
                    }

                    if (st.status === 'correct') {
                      return (
                        <span
                          key={`tok-${tIdx}`}
                          className="relative inline-flex flex-col items-center justify-center min-w-[2.1rem] sm:min-w-[2.45rem] h-9 sm:h-11 px-1 rounded-lg border bg-emerald-50 border-emerald-300 text-slate-900 text-lg sm:text-2xl font-semibold transition-all duration-200"
                          title={st.selfCorrected ? '已自我纠正' : '背诵正确'}
                        >
                          {node.char}
                          {st.selfCorrected && (
                            <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-sky-500" />
                          )}
                        </span>
                      );
                    }

                    if (st.status === 'hinted') {
                      return (
                        <span
                          key={`tok-${tIdx}`}
                          className="relative inline-flex flex-col items-center justify-center min-w-[2.1rem] sm:min-w-[2.45rem] min-h-9 sm:min-h-11 px-1 py-0.5 rounded-lg border bg-amber-100 border-amber-400 text-amber-950 font-semibold transition-all duration-200"
                          title="使用了提示"
                        >
                          {settings.showPinyinOnHint && (
                            <span className="text-[10px] leading-none font-sans text-amber-700 mb-0.5">
                              {tok.pinyin}
                            </span>
                          )}
                          <span className="text-lg sm:text-2xl leading-none">{node.char}</span>
                        </span>
                      );
                    }

                    if (st.status === 'missed' || st.status === 'wrong') {
                      return (
                        <span
                          key={`tok-${tIdx}`}
                          className="inline-flex items-center justify-center min-w-[2.1rem] sm:min-w-[2.45rem] h-9 sm:h-11 px-1 rounded-lg border border-dashed border-rose-300 bg-rose-50/80 text-rose-400 text-sm font-sans select-none"
                          title="此处可能漏字或读错（重读这一句可自动修正！）"
                        >
                          ?
                        </span>
                      );
                    }

                    if (isPreview) {
                      return (
                        <span
                          key={`tok-${tIdx}`}
                          className="inline-flex items-center justify-center min-w-[2.1rem] sm:min-w-[2.45rem] h-9 sm:h-11 px-1 rounded-lg border bg-teal-50/90 border-teal-300 text-teal-800 text-lg sm:text-2xl font-medium transition-all duration-150"
                        >
                          {node.char}
                        </span>
                      );
                    }

                    return (
                      <span
                        key={`tok-${tIdx}`}
                        ref={isCurrentCursor ? activeCursorElRef : null}
                        className={`inline-flex items-center justify-center min-w-[2.1rem] sm:min-w-[2.45rem] h-9 sm:h-11 px-1 rounded-lg border select-none transition-all ${
                          isCurrentCursor
                            ? 'cursor-tile-active bg-emerald-50 border-emerald-500 ring-2 ring-emerald-300/60 text-emerald-500 text-xs font-sans font-bold'
                            : 'bg-stone-100/90 border-stone-200/90 text-stone-300 text-xs font-sans'
                        }`}
                      >
                        {isCurrentCursor ? '●' : ''}
                      </span>
                    );
                  })}
                </div>
              </div>
            ));
          })()}
        </div>

        {/* Helpful Kid Footer Legend */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-3 rounded bg-emerald-100 border border-emerald-400 inline-block" />
              背对自动翻开
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-3 rounded bg-amber-100 border border-amber-400 inline-block" />
              偷看提示（家长可见）
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-3 rounded bg-rose-50 border border-dashed border-rose-300 inline-block" />
              疑似漏读（重念该句可自纠！）
            </span>
          </div>
          <span className="text-stone-400">支持大马华语发音容错 · 全程录音供爸妈抽查</span>
        </div>
      </div>
    </div>
  );
}
