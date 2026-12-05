import React, { useState } from 'react';
import {
  Plus,
  BookOpen,
  Share2,
  Trash2,
  Edit3,
  Check,
  Mic,
  CheckCircle2,
} from 'lucide-react';
import { encodeShareAssignment } from '../lib/storage';
import { parseArticle } from '../lib/aligner';

export default function ArticleLibrary({
  articles,
  selectedId,
  attempts,
  onSelectArticle,
  onSaveArticle,
  onDeleteArticle,
}) {
  const [editing, setEditing] = useState(null); // null | { id?, title, category, content }
  const [copiedShareId, setCopiedShareId] = useState(null);

  const todayStr = new Date().toDateString();

  const handleShare = async (article) => {
    const url = encodeShareAssignment(article);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedShareId(article.id);
      setTimeout(() => setCopiedShareId(null), 2400);
    } catch {
      window.prompt('复制以下背诵链接发给孩子的平板/电脑：', url);
    }
  };

  const handleSubmitForm = (e) => {
    e.preventDefault();
    if (!editing.title.trim() || !editing.content.trim()) return;
    onSaveArticle({
      id: editing.id || `art-${Date.now()}`,
      title: editing.title.trim(),
      category: editing.category.trim() || '每日背诵',
      content: editing.content.trim(),
      createdAt: editing.createdAt || new Date().toISOString(),
    });
    setEditing(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900">
            📚 每日背诵课文库
          </h2>
          <p className="text-xs sm:text-sm text-stone-500">
            家长粘贴新课文后，可直接在这台设备背诵，或点「分享链接」发到孩子的平板打开即背。
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            setEditing({ title: '', category: '每日背诵', content: '' })
          }
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition cursor-pointer"
        >
          <Plus className="w-4 h-4" /> 添加新课文
        </button>
      </div>

      {/* Add / Edit Form Card */}
      {editing && (
        <form
          onSubmit={handleSubmitForm}
          className="bg-white rounded-2xl border-2 border-emerald-300 shadow-md p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-900">
              {editing.id ? '编辑课文' : '➕ 添加新背诵文章'}
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-600 mb-1">
                文章标题 *
              </label>
              <input
                type="text"
                required
                placeholder="例如：匆匆（第一段）/ 桃花源记"
                value={editing.title}
                onChange={(e) =>
                  setEditing({ ...editing, title: e.target.value })
                }
                className="w-full px-3.5 py-2 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1">
                分类标签
              </label>
              <input
                type="text"
                placeholder="华小课文 / 古诗"
                value={editing.category}
                onChange={(e) =>
                  setEditing({ ...editing, category: e.target.value })
                }
                className="w-full px-3.5 py-2 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1">
              正文内容（简体中文）*
            </label>
            <textarea
              rows={6}
              required
              placeholder="在此粘贴今天要背诵的中文段落或古诗……"
              value={editing.content}
              onChange={(e) =>
                setEditing({ ...editing, content: e.target.value })
              }
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-base font-serif-sc leading-relaxed"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="px-4 py-2 rounded-xl text-sm font-medium bg-stone-100 hover:bg-stone-200 text-slate-700 cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
            >
              保存并设为当前课文
            </button>
          </div>
        </form>
      )}

      {/* Article Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {articles.map((art) => {
          const charCount = parseArticle(art.content).tokens.length;
          const artAttempts = attempts.filter((a) => a.articleId === art.id);
          const doneToday = artAttempts.find(
            (a) => new Date(a.createdAt).toDateString() === todayStr
          );
          const bestPct =
            artAttempts.length > 0
              ? Math.max(...artAttempts.map((a) => a.report?.accuracyPct || 0))
              : null;
          const isSelected = art.id === selectedId;

          return (
            <div
              key={art.id}
              className={`bg-white rounded-2xl border p-5 flex flex-col justify-between transition shadow-xs ${
                isSelected
                  ? 'border-emerald-500 ring-2 ring-emerald-200/70'
                  : 'border-stone-200/90 hover:border-stone-300'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-stone-100 text-stone-600">
                      {art.category || '每日背诵'}
                    </span>
                    <span className="text-xs text-stone-400">{charCount} 字</span>
                  </div>

                  {doneToday ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                      <CheckCircle2 className="w-3.5 h-3.5" /> 今日已背{' '}
                      {doneToday.report?.accuracyPct}%
                    </span>
                  ) : bestPct !== null ? (
                    <span className="text-xs text-stone-500">
                      最高 {bestPct}%
                    </span>
                  ) : null}
                </div>

                <h3 className="text-lg font-bold text-slate-900 font-serif-sc">
                  {art.title}
                </h3>
                <p className="text-sm text-stone-600 mt-1.5 line-clamp-3 font-serif-sc whitespace-pre-line">
                  {art.content}
                </p>
              </div>

              <div className="mt-4 pt-3 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectArticle(art.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer"
                >
                  <Mic className="w-3.5 h-3.5" /> 去背这篇
                </button>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleShare(art)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-stone-100 hover:bg-stone-200 text-stone-700 transition cursor-pointer"
                    title="生成免服务器链接发给孩子的设备"
                  >
                    {copiedShareId === art.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" /> 已复制链接
                      </>
                    ) : (
                      <>
                        <Share2 className="w-3.5 h-3.5" /> 布置链接
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setEditing(art)}
                    className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-500 hover:text-slate-800 cursor-pointer"
                    title="编辑课文"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>

                  {articles.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteArticle(art.id)}
                      className="p-1.5 rounded-lg hover:bg-rose-50 text-stone-400 hover:text-rose-600 cursor-pointer"
                      title="删除课文"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
