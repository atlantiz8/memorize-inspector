import React, { useState } from 'react';
import { X, Cpu, Sliders } from 'lucide-react';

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
          <div className="rounded-2xl bg-stone-50 border border-stone-200 p-4 flex gap-2 text-xs text-stone-600">
            <Cpu className="w-4 h-4 text-emerald-600 shrink-0" />
            语音识别使用 Chrome / Edge 内置的普通话（zh-CN）即时听写，马来西亚口音由下方容错规则处理。
          </div>

          {/* Malaysian Mandarin Phonetic Tolerance */}
          <div className="space-y-2.5">
            <div className="font-bold text-slate-800">
              1. 大马华语发音容错规则（防止把马来西亚口音误判背错）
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
