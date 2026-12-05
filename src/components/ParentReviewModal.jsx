import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Play,
  Square,
  CheckCircle2,
  AlertCircle,
  Lightbulb,
  Clock,
  Copy,
  Check,
  Headphones,
  RotateCcw,
} from 'lucide-react';
import { parseArticle } from '../lib/aligner';
import { SnippetAudioPlayer } from '../lib/audioRecorder';

function formatTime(ms) {
  const sec = Math.max(0, Math.floor((ms || 0) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function ParentReviewModal({ attempt, onClose, onRetry }) {
  const [playingSentenceIdx, setPlayingSentenceIdx] = useState(null);
  const [playingPlaylist, setPlayingPlaylist] = useState(false);
  const [copied, setCopied] = useState(false);
  const [fullAudioUrl, setFullAudioUrl] = useState(null);

  const playerRef = useRef(null);
  const playlistCancelRef = useRef(false);

  useEffect(() => {
    playerRef.current = new SnippetAudioPlayer();
    if (attempt?.audioBlob && attempt.audioBlob.size > 0) {
      const url = URL.createObjectURL(attempt.audioBlob);
      setFullAudioUrl(url);
      return () => {
        URL.revokeObjectURL(url);
        playerRef.current?.dispose();
      };
    }
    return () => {
      playerRef.current?.dispose();
    };
  }, [attempt]);

  if (!attempt) return null;

  const { report, articleTitle, articleContent, audioBlob, createdAt } = attempt;
  const parsed = parseArticle(articleContent);
  const states = report?.states || [];
  const sentences = report?.sentences || [];
  const flagged = report?.flaggedSentences || [];

  const stopAudio = () => {
    playlistCancelRef.current = true;
    playerRef.current?.stop();
    setPlayingSentenceIdx(null);
    setPlayingPlaylist(false);
  };

  const handlePlaySentence = async (sent) => {
    if (!audioBlob || audioBlob.size === 0) return;
    if (playingSentenceIdx === sent.sentenceIdx && !playingPlaylist) {
      stopAudio();
      return;
    }
    playlistCancelRef.current = true;
    setPlayingPlaylist(false);
    setPlayingSentenceIdx(sent.sentenceIdx);
    try {
      await playerRef.current.playRange(audioBlob, sent.startMs, sent.endMs, () => {
        setPlayingSentenceIdx(null);
      });
    } catch {
      setPlayingSentenceIdx(null);
    }
  };

  const handlePlayAllFlagged = async () => {
    if (!audioBlob || audioBlob.size === 0 || flagged.length === 0) return;
    if (playingPlaylist) {
      stopAudio();
      return;
    }

    playlistCancelRef.current = false;
    setPlayingPlaylist(true);

    const playNext = async (idx) => {
      if (playlistCancelRef.current || idx >= flagged.length) {
        setPlayingPlaylist(false);
        setPlayingSentenceIdx(null);
        return;
      }
      const s = flagged[idx];
      setPlayingSentenceIdx(s.sentenceIdx);
      try {
        await playerRef.current.playRange(audioBlob, s.startMs, s.endMs, () => {
          if (!playlistCancelRef.current) {
            setTimeout(() => playNext(idx + 1), 320);
          }
        });
      } catch {
        setPlayingPlaylist(false);
        setPlayingSentenceIdx(null);
      }
    };

    playNext(0);
  };

  const handleCopySummary = async () => {
    const issueLines = flagged.map(
      (f) => `  • "${f.text}" (${f.wrongCount ? `漏/错${f.wrongCount}字` : ''}${f.wrongCount && f.hintCount ? '，' : ''}${f.hintCount ? `提示${f.hintCount}字` : ''})`
    );
    const summary = [
      `📘《${articleTitle}》背诵检查报告`,
      `✅ 准确率：${report.accuracyPct}% (${report.correct}/${report.total}字)`,
      `💡 偷看提示：${report.peekCount} 次 (${report.hinted}字)`,
      `❌ 漏背/读错：${report.errors} 字`,
      `⏱️ 背诵耗时：${formatTime(report.durationMs)}`,
      flagged.length > 0 ? `🔍 需留意句子：\n${issueLines.join('\n')}` : `🌟 全篇流利无错漏！`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore
    }
  };

  const passedWell = report.accuracyPct >= 90 && report.peekCount <= 2;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-stone-200">
        {/* Top Modal Header */}
        <div
          className={`px-5 sm:px-7 py-5 border-b flex items-center justify-between ${
            passedWell
              ? 'bg-gradient-to-r from-emerald-50 to-teal-50 border-emerald-200/70'
              : 'bg-gradient-to-r from-amber-50 to-rose-50 border-amber-200/70'
          }`}
        >
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                  passedWell
                    ? 'bg-emerald-600 text-white'
                    : 'bg-amber-500 text-white'
                }`}
              >
                {passedWell ? '🌟 过关达标' : '📝 需要巩固'}
              </span>
              <span className="text-xs text-stone-500">
                {new Date(createdAt).toLocaleString('zh-CN', {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>
            <h3 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1 font-serif-sc">
              《{articleTitle}》家长免盯屏报告
            </h3>
          </div>

          <button
            type="button"
            onClick={() => {
              stopAudio();
              onClose?.();
            }}
            className="p-2 rounded-full hover:bg-black/5 text-slate-500 hover:text-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 sm:p-7 overflow-y-auto space-y-6">
          {/* 4 Key Parent Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/70 p-3.5">
              <div className="text-xs text-emerald-700 font-medium flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> 独立背对率
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-emerald-900 mt-1">
                {report.accuracyPct}%
              </div>
              <div className="text-xs text-emerald-700/80">
                {report.correct} / {report.total} 字
              </div>
            </div>

            <div className="rounded-2xl bg-rose-50/70 border border-rose-200/70 p-3.5">
              <div className="text-xs text-rose-700 font-medium flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" /> 漏背 / 读错
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-rose-900 mt-1">
                {report.errors} <span className="text-sm font-normal">字</span>
              </div>
              <div className="text-xs text-rose-700/80">
                {report.errors === 0 ? '一字不漏！' : '可点下方红字试听'}
              </div>
            </div>

            <div className="rounded-2xl bg-amber-50/70 border border-amber-200/70 p-3.5">
              <div className="text-xs text-amber-800 font-medium flex items-center gap-1">
                <Lightbulb className="w-3.5 h-3.5" /> 偷看提示
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-amber-900 mt-1">
                {report.peekCount} <span className="text-sm font-normal">次</span>
              </div>
              <div className="text-xs text-amber-800/80">共提示 {report.hinted} 字</div>
            </div>

            <div className="rounded-2xl bg-stone-50 border border-stone-200/80 p-3.5">
              <div className="text-xs text-stone-600 font-medium flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> 背诵耗时
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-slate-800 mt-1">
                {formatTime(report.durationMs)}
              </div>
              <div className="text-xs text-stone-500">全程本地录音存证</div>
            </div>
          </div>

          {/* Fast Parent Mistake Audio Inspector */}
          {audioBlob && audioBlob.size > 0 && (
            <div className="rounded-2xl bg-slate-900 text-white p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Headphones className="w-5 h-5 text-emerald-400 shrink-0" />
                  <div>
                    <div className="font-semibold text-sm sm:text-base">
                      家长极速抽查录音
                    </div>
                    <div className="text-xs text-slate-400">
                      {flagged.length > 0
                        ? `无需听完全篇！系统已定位 ${flagged.length} 句卡壳/漏背片段，一键连播核实：`
                        : '全篇零失误！您可以点击下方任意句子抽查原声录音：'}
                    </div>
                  </div>
                </div>

                {flagged.length > 0 && (
                  <button
                    type="button"
                    onClick={handlePlayAllFlagged}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
                      playingPlaylist
                        ? 'bg-rose-500 hover:bg-rose-600 text-white'
                        : 'bg-emerald-500 hover:bg-emerald-600 text-slate-950'
                    }`}
                  >
                    {playingPlaylist ? (
                      <>
                        <Square className="w-4 h-4 fill-current" /> 停止连播
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-current" /> 只听错漏处 ({flagged.length} 句)
                      </>
                    )}
                  </button>
                )}
              </div>

              {fullAudioUrl && (
                <details className="text-xs text-slate-400 pt-1">
                  <summary className="cursor-pointer hover:text-slate-200 select-none">
                    展开完整全程录音播放器 ({formatTime(report.durationMs)})
                  </summary>
                  <audio controls src={fullAudioUrl} className="w-full mt-2 h-9" />
                </details>
              )}
            </div>
          )}

          {/* Sentence-by-Sentence Annotated Breakdown with One-Tap Replay */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-700">
                逐句详情与点击原声回放
              </h4>
              <div className="flex items-center gap-3 text-xs text-stone-500">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" /> 正确
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 inline-block" /> 提示
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-rose-500 inline-block" /> 漏/错
                </span>
              </div>
            </div>

            <div className="space-y-2">
              {sentences.map((sent) => {
                const isPlaying = playingSentenceIdx === sent.sentenceIdx;
                const tokensInSent = parsed.tokens.slice(
                  sent.startTokenIdx,
                  sent.endTokenIdx + 1
                );

                return (
                  <div
                    key={sent.sentenceIdx}
                    className={`rounded-xl border p-3 sm:p-3.5 flex items-start justify-between gap-3 transition ${
                      isPlaying
                        ? 'bg-emerald-50/90 border-emerald-400 ring-2 ring-emerald-200'
                        : sent.hasMistake
                        ? 'bg-rose-50/40 border-rose-200'
                        : sent.hasHint
                        ? 'bg-amber-50/40 border-amber-200'
                        : 'bg-stone-50/60 border-stone-200/70'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-1 font-serif-sc text-lg leading-relaxed">
                      {tokensInSent.map((tok) => {
                        const st = states[tok.index] || { status: 'correct' };
                        if (st.status === 'missed' || st.status === 'wrong') {
                          return (
                            <span
                              key={tok.index}
                              className="inline-flex flex-col items-center px-1.5 py-0.5 rounded-md bg-rose-100 border border-rose-300 text-rose-900 font-bold"
                              title={
                                st.heardChar
                                  ? `读成: "${st.heardChar}"`
                                  : '漏背未读'
                              }
                            >
                              <span>{tok.char}</span>
                              <span className="text-[10px] font-sans font-normal text-rose-700 leading-none">
                                {st.heardChar ? `误:${st.heardChar}` : '漏'}
                              </span>
                            </span>
                          );
                        }
                        if (st.status === 'hinted') {
                          return (
                            <span
                              key={tok.index}
                              className="inline-flex flex-col items-center px-1.5 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-950 font-semibold"
                              title="此处点击了提示"
                            >
                              <span>{tok.char}</span>
                              <span className="text-[10px] font-sans font-normal text-amber-800 leading-none">
                                提示
                              </span>
                            </span>
                          );
                        }
                        return (
                          <span
                            key={tok.index}
                            className={`px-0.5 ${
                              st.selfCorrected
                                ? 'text-sky-800 underline decoration-sky-400 decoration-dotted'
                                : 'text-slate-800'
                            }`}
                            title={st.selfCorrected ? '卡壳后自己纠正成功' : '正确'}
                          >
                            {tok.char}
                          </span>
                        );
                      })}
                    </div>

                    {audioBlob && audioBlob.size > 0 && (
                      <button
                        type="button"
                        onClick={() => handlePlaySentence(sent)}
                        className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                          isPlaying
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : sent.hasIssue
                            ? 'bg-white hover:bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-white hover:bg-stone-100 text-stone-600 border-stone-200'
                        }`}
                      >
                        {isPlaying ? (
                          <>
                            <Square className="w-3 h-3 fill-current" /> 停止
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3 fill-current" /> {formatTime(sent.startMs)}
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer Action Buttons */}
        <div className="px-5 sm:px-7 py-4 bg-stone-50 border-t border-stone-200 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-white hover:bg-stone-100 text-slate-700 border border-stone-200 transition cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-emerald-600" /> 已复制文字报告（可发 WhatsApp/微信）
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" /> 复制成绩发给爸妈
              </>
            )}
          </button>

          <div className="flex items-center gap-2.5">
            {onRetry && (
              <button
                type="button"
                onClick={() => {
                  stopAudio();
                  onRetry();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold bg-amber-100 hover:bg-amber-200 text-amber-900 transition cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" /> 再背一次
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                stopAudio();
                onClose?.();
              }}
              className="px-5 py-2 rounded-xl text-sm font-semibold bg-slate-900 hover:bg-slate-800 text-white transition cursor-pointer"
            >
              完成查看
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
