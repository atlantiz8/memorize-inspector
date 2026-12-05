import React, { useState } from 'react';
import { X, Cpu, Sliders, KeyRound, Server } from 'lucide-react';

export default function SettingsModal({ settings, onSave, onClose }) {
  const [draft, setDraft] = useState(() => JSON.parse(JSON.stringify(settings)));

  const updateMatch = (key, val) => {
    setDraft((prev) => ({
      ...prev,
      matchOptions: {
        ...prev.matchOptions,
        [key]: val,
      },
    }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave(draft);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-stone-200"
      >
        <div className="px-6 py-4 bg-stone-50 border-b border-stone-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sliders className="w-5 h-5 text-emerald-600" />
            <h3 className="text-lg font-bold text-slate-900">
              语音识别引擎与大马华语容错设置
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-stone-200 text-stone-500 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6 text-sm">
          {/* ASR Engine Selection */}
          <div className="space-y-3">
            <label className="font-bold text-slate-800 flex items-center gap-1.5">
              <Cpu className="w-4 h-4 text-emerald-600" />
              1. 语音转文字（ASR）模式
            </label>

            <div className="grid grid-cols-1 gap-2.5">
              {[
                {
                  id: 'hybrid',
                  title: '🐻 推荐混合：BlackBear-ASR (OpenFormosa) + 大马华语即时预览',
                  desc: '零延迟边念边翻字，每句停顿时由台湾黑熊 BlackBear-ASR 自动复核；免搭服务器，直接部署在 GitHub Pages 可用。',
                },
                {
                  id: 'blackbear-hf',
                  title: '🐻 纯 BlackBear-ASR（Hugging Face 云端直连）',
                  desc: '完全使用 OpenFormosa BlackBear-ASR 辨识语音分片（每念完一小句约 1.5~3 秒翻开该句文字）。',
                },
                {
                  id: 'blackbear-self',
                  title: '🖥️ 自建 BlackBear-ASR 服务器（仓库附带 server/blackbear_server.py）',
                  desc: '连接您自己电脑 / 云端 GPU 运行的 BlackBear-ASR 服务，无任何免费配额限制。',
                },
                {
                  id: 'webspeech',
                  title: '⚡ 纯浏览器大马华语（Chrome / Edge 内置 cmn-Hans-MY）',
                  desc: '100% 免费无额度限制，配合本应用的大马华语拼音容错算法同样精准。',
                },
              ].map((opt) => (
                <label
                  key={opt.id}
                  className={`flex items-start gap-3 p-3.5 rounded-2xl border cursor-pointer transition ${
                    draft.asrMode === opt.id
                      ? 'bg-emerald-50/70 border-emerald-500 ring-1 ring-emerald-400'
                      : 'bg-white border-stone-200 hover:border-stone-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="asrMode"
                    checked={draft.asrMode === opt.id}
                    onChange={() => setDraft({ ...draft, asrMode: opt.id })}
                    className="mt-1 accent-emerald-600"
                  />
                  <div>
                    <div className="font-semibold text-slate-900">{opt.title}</div>
                    <div className="text-xs text-stone-500 mt-0.5">{opt.desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* BlackBear HF Token / Space Config */}
          {(draft.asrMode === 'hybrid' || draft.asrMode === 'blackbear-hf') && (
            <div className="rounded-2xl bg-stone-50 border border-stone-200 p-4 space-y-3">
              <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-amber-600" />
                BlackBear-ASR Hugging Face 连接参数（可选）
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-stone-600 mb-1">
                    Space 名称
                  </label>
                  <input
                    type="text"
                    value={draft.hfSpaceId}
                    onChange={(e) =>
                      setDraft({ ...draft, hfSpaceId: e.target.value })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-stone-300 bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-stone-600 mb-1">
                    免费 HF Read Token（可留空，填入可大幅提升每日免费 GPU 时长）
                  </label>
                  <input
                    type="password"
                    placeholder="hf_..."
                    value={draft.hfToken}
                    onChange={(e) =>
                      setDraft({ ...draft, hfToken: e.target.value })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-stone-300 bg-white text-xs"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-stone-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.useHotwords}
                  onChange={(e) =>
                    setDraft({ ...draft, useHotwords: e.target.checked })
                  }
                  className="accent-emerald-600"
                />
                自动向 BlackBear-ASR 提供打乱顺序的生僻词表（Hotwords），提升古诗文识别率且不泄题
              </label>
            </div>
          )}

          {/* Self-hosted URL Config */}
          {draft.asrMode === 'blackbear-self' && (
            <div className="rounded-2xl bg-stone-50 border border-stone-200 p-4 space-y-2">
              <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                <Server className="w-4 h-4 text-emerald-600" />
                自建 BlackBear-ASR 服务地址
              </div>
              <input
                type="url"
                placeholder="http://localhost:8000 或 https://your-tunnel.trycloudflare.com"
                value={draft.selfHostedUrl}
                onChange={(e) =>
                  setDraft({ ...draft, selfHostedUrl: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs"
              />
              <p className="text-xs text-stone-500">
                注：从 HTTPS 的 GitHub Pages 访问本地电脑时，可使用 localhost（同机 Chrome 允许）或 Cloudflare Tunnel / Tailscale HTTPS。
              </p>
            </div>
          )}

          {/* Malaysian Mandarin Phonetic Tolerance */}
          <div className="space-y-2.5">
            <div className="font-bold text-slate-800">
              2. 大马华语发音容错规则（防止把马来西亚口音误判背错）
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex items-center gap-2.5 p-3 rounded-xl border border-stone-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.matchOptions.retroflexMerger}
                  onChange={(e) =>
                    updateMatch('retroflexMerger', e.target.checked)
                  }
                  className="accent-emerald-600"
                />
                <div>
                  <div className="font-medium text-slate-800">
                    平翘舌容错 (zh/ch/sh = z/c/s)
                  </div>
                  <div className="text-xs text-stone-500">如：是/四、知/姿、山/三</div>
                </div>
              </label>

              <label className="flex items-center gap-2.5 p-3 rounded-xl border border-stone-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.matchOptions.nasalMerger}
                  onChange={(e) => updateMatch('nasalMerger', e.target.checked)}
                  className="accent-emerald-600"
                />
                <div>
                  <div className="font-medium text-slate-800">
                    前后鼻音容错 (-in/-ing, -en/-eng)
                  </div>
                  <div className="text-xs text-stone-500">如：心/星、真/争、风/分</div>
                </div>
              </label>

              <label className="flex items-center gap-2.5 p-3 rounded-xl border border-stone-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.matchOptions.ignoreTones}
                  onChange={(e) => updateMatch('ignoreTones', e.target.checked)}
                  className="accent-emerald-600"
                />
                <div>
                  <div className="font-medium text-slate-800">声调宽松比对</div>
                  <div className="text-xs text-stone-500">
                    快速流利背诵时不因变调卡壳
                  </div>
                </div>
              </label>

              <label className="flex items-center gap-2.5 p-3 rounded-xl border border-stone-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.matchOptions.nlMerger}
                  onChange={(e) => updateMatch('nlMerger', e.target.checked)}
                  className="accent-emerald-600"
                />
                <div>
                  <div className="font-medium text-slate-800">
                    鼻边音容错 (n = l)
                  </div>
                  <div className="text-xs text-stone-500">如：南/蓝、男/篮</div>
                </div>
              </label>
            </div>
          </div>

          {/* Hint & Camera OCR Options */}
          <div className="space-y-4 pt-2 border-t border-stone-100">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <label className="font-semibold text-slate-800 block">
                  每次点击「提示」翻开字数
                </label>
                <span className="text-xs text-stone-500">
                  提示过的字在家长报告中会标黄记录
                </span>
              </div>
              <select
                value={draft.peekCharCount}
                onChange={(e) =>
                  setDraft({ ...draft, peekCharCount: Number(e.target.value) })
                }
                className="px-3 py-2 rounded-xl border border-stone-300 bg-white font-medium"
              >
                <option value={1}>每次 1 个字</option>
                <option value={3}>每次 3 个字（推荐）</option>
                <option value={5}>每次 5 个字</option>
              </select>
            </div>

            <div className="rounded-2xl bg-stone-50 border border-stone-200 p-3.5 space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                📷 拍照识字增强：Gemini API Key（可选，留空默认使用免费 PP-OCRv6）
              </label>
              <input
                type="password"
                placeholder="AIza... (可留空；填入免费 Google AI Studio Key 可增强弯曲书页/手写识别)"
                value={draft.geminiApiKey || ''}
                onChange={(e) =>
                  setDraft({ ...draft, geminiApiKey: e.target.value })
                }
                className="w-full px-3 py-1.5 rounded-lg border border-stone-300 bg-white text-xs"
              />
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-stone-50 border-t border-stone-200 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm font-medium bg-white border border-stone-200 hover:bg-stone-100 text-slate-700 cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            className="px-5 py-2 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
          >
            保存设置
          </button>
        </div>
      </form>
    </div>
  );
}
