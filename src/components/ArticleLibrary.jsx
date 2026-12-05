import React, { useEffect, useRef, useState } from 'react';
import {
  Plus,
  Camera,
  ImagePlus,
  Sparkles,
  RotateCw,
  ArrowLeft,
  ArrowRight,
  X,
  Share2,
  Trash2,
  Edit3,
  Check,
  Mic,
  CheckCircle2,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { encodeShareAssignment } from '../lib/storage';
import { parseArticle } from '../lib/aligner';
import {
  MAX_ARTICLE_IMAGES,
  preprocessCameraImage,
  parseArticleFromImages,
} from '../lib/articleOcr';

function defaultDateTitle() {
  const now = new Date();
  return `课本背诵 (${now.getMonth() + 1}月${now.getDate()}日)`;
}

export default function ArticleLibrary({
  articles,
  selectedId,
  attempts,
  settings,
  autoOpenCamera = false,
  onClearAutoOpenCamera,
  onSelectArticle,
  onSaveArticle,
  onDeleteArticle,
}) {
  const [editing, setEditing] = useState(null); // null | { id?, title, category, content }
  const [copiedShareId, setCopiedShareId] = useState(null);

  // Up to 3 camera/gallery photos state: [{ id, rawFile, rotation, blob, previewUrl }]
  const [photos, setPhotos] = useState([]);
  const [filterPinyin, setFilterPinyin] = useState(true);
  const [ocrStatus, setOcrStatus] = useState(null); // null | { loading: bool, message: string, error?: bool }

  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);

  const todayStr = new Date().toDateString();

  // Cleanup preview object URLs
  const clearPhotos = (list) => {
    (list || []).forEach((p) => {
      if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
    });
  };

  useEffect(() => {
    if (autoOpenCamera) {
      setEditing({ title: '', category: '课本拍照', content: '' });
      setOcrStatus(null);
      onClearAutoOpenCamera?.();
    }
  }, [autoOpenCamera, onClearAutoOpenCamera]);

  const closeEditor = () => {
    clearPhotos(photos);
    setPhotos([]);
    setOcrStatus(null);
    setEditing(null);
  };

  const handleFilesSelected = async (fileList) => {
    const incoming = Array.from(fileList || []).filter((f) =>
      f.type.startsWith('image/')
    );
    if (incoming.length === 0) return;

    const remainingSlots = MAX_ARTICLE_IMAGES - photos.length;
    if (remainingSlots <= 0) {
      setOcrStatus({
        loading: false,
        error: true,
        message: `最多只能添加 ${MAX_ARTICLE_IMAGES} 张照片，请先删除一张再拍。`,
      });
      return;
    }

    const slice = incoming.slice(0, remainingSlots);
    setOcrStatus({ loading: true, message: '正在优化照片清晰度…' });

    try {
      const processed = [];
      for (const file of slice) {
        const res = await preprocessCameraImage(file, 0);
        processed.push({
          id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          rawFile: file,
          rotation: 0,
          blob: res.blob,
          previewUrl: res.previewUrl,
        });
      }
      setPhotos((prev) => [...prev, ...processed]);
      setOcrStatus(null);
    } catch (err) {
      setOcrStatus({
        loading: false,
        error: true,
        message: err?.message || '处理照片失败，请重拍试试。',
      });
    }
  };

  const handleRotatePhoto = async (photoId) => {
    const target = photos.find((p) => p.id === photoId);
    if (!target) return;
    const nextRot = (target.rotation + 90) % 360;

    try {
      const res = await preprocessCameraImage(target.rawFile, nextRot);
      setPhotos((prev) =>
        prev.map((p) => {
          if (p.id !== photoId) return p;
          if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
          return {
            ...p,
            rotation: nextRot,
            blob: res.blob,
            previewUrl: res.previewUrl,
          };
        })
      );
    } catch {
      // ignore
    }
  };

  const handleMovePhoto = (index, dir) => {
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= photos.length) return;
    setPhotos((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(targetIdx, 0, item);
      return copy;
    });
  };

  const handleRemovePhoto = (photoId) => {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === photoId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== photoId);
    });
  };

  const handleRunOcr = async () => {
    if (photos.length === 0) return;
    setOcrStatus({
      loading: true,
      message: `正在识别第 1 / ${photos.length} 张照片…`,
    });

    try {
      const result = await parseArticleFromImages(photos, {
        filterPinyin,
        geminiApiKey: settings?.geminiApiKey || '',
        onProgress: (p) => setOcrStatus({ loading: true, message: p.message }),
      });

      if (!result.content) {
        setOcrStatus({
          loading: false,
          error: true,
          message: '未能在照片中识别出清晰的中文课文，请确认光线充足或旋转照片方向后重试。',
        });
        return;
      }

      setEditing((prev) => ({
        ...(prev || { category: '课本拍照' }),
        title: prev?.title?.trim()
          ? prev.title
          : result.suggestedTitle || defaultDateTitle(),
        content: prev?.content?.trim()
          ? `${prev.content.trim()}\n${result.content}`
          : result.content,
      }));

      setOcrStatus({
        loading: false,
        error: false,
        message: `✅ 已成功从 ${photos.length} 张照片提取课文！请核对下方文字后点击保存即可开始背诵。`,
      });
    } catch (err) {
      setOcrStatus({
        loading: false,
        error: true,
        message: `图片识别失败：${err?.message || '请检查网络后重试'}`,
      });
    }
  };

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
    if (!editing.content.trim()) return;
    const finalTitle = editing.title.trim() || defaultDateTitle();
    onSaveArticle({
      id: editing.id || `art-${Date.now()}`,
      title: finalTitle,
      category: editing.category.trim() || '每日背诵',
      content: editing.content.trim(),
      createdAt: editing.createdAt || new Date().toISOString(),
    });
    closeEditor();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900">
            📚 每日背诵课文库
          </h2>
          <p className="text-xs sm:text-sm text-stone-500">
            直接用平板/手机拍下课本（最多 3 页自动拼接识别），或手动粘贴课文。
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              clearPhotos(photos);
              setPhotos([]);
              setOcrStatus(null);
              setEditing({ title: '', category: '课本拍照', content: '' });
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition cursor-pointer"
          >
            <Camera className="w-4 h-4" /> 拍照导入课文 (最多3张)
          </button>

          <button
            type="button"
            onClick={() => {
              clearPhotos(photos);
              setPhotos([]);
              setOcrStatus(null);
              setEditing({ title: '', category: '每日背诵', content: '' });
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-sm font-medium bg-white border border-stone-200 hover:bg-stone-100 text-slate-700 transition cursor-pointer"
          >
            <Plus className="w-4 h-4" /> 手动输入
          </button>
        </div>
      </div>

      {/* Add / Camera OCR / Edit Form Card */}
      {editing && (
        <form
          onSubmit={handleSubmitForm}
          className="bg-white rounded-2xl border-2 border-emerald-300 shadow-md p-4 sm:p-6 space-y-5"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-900 text-base sm:text-lg">
              {editing.id ? '编辑课文' : '📷 拍照识别 / 添加新背诵课文'}
            </h3>
            <button
              type="button"
              onClick={closeEditor}
              className="p-1.5 rounded-full hover:bg-stone-100 text-stone-500 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Camera & Multi-Photo OCR Box (Up to 3 images) */}
          <div className="rounded-2xl bg-emerald-50/50 border border-emerald-200/80 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-sm text-emerald-950 flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-emerald-600" />
                  拍摄课本页面自动转成文字（已选 {photos.length} / {MAX_ARTICLE_IMAGES} 张）
                </div>
                <p className="text-xs text-stone-600 mt-0.5">
                  支持连拍最多 3 页课文，系统会按第 1→3 页顺序自动识别并过滤头顶汉语拼音。
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {/* Hidden Native Camera Input (opens rear tablet/phone camera directly) */}
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    handleFilesSelected(e.target.files);
                    e.target.value = '';
                  }}
                />
                {/* Hidden Gallery Multi-Select Input */}
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    handleFilesSelected(e.target.files);
                    e.target.value = '';
                  }}
                />

                <button
                  type="button"
                  disabled={photos.length >= MAX_ARTICLE_IMAGES || ocrStatus?.loading}
                  onClick={() => cameraInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition cursor-pointer disabled:opacity-40"
                >
                  <Camera className="w-4 h-4" />
                  {photos.length === 0 ? '打开相机拍照' : `继续拍第 ${photos.length + 1} 张`}
                </button>

                <button
                  type="button"
                  disabled={photos.length >= MAX_ARTICLE_IMAGES || ocrStatus?.loading}
                  onClick={() => galleryInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium bg-white border border-stone-300 hover:bg-stone-50 text-slate-700 transition cursor-pointer disabled:opacity-40"
                >
                  <ImagePlus className="w-4 h-4" /> 从相册选图
                </button>
              </div>
            </div>

            {/* 3 Photo Slots Preview Strip */}
            {photos.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {photos.map((p, idx) => (
                  <div
                    key={p.id}
                    className="relative rounded-xl bg-white border border-stone-200 p-2 shadow-2xs flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between mb-1.5 px-1">
                      <span className="text-xs font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md">
                        第 {idx + 1} 页
                      </span>
                      <div className="flex items-center gap-1">
                        {photos.length > 1 && (
                          <>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => handleMovePhoto(idx, -1)}
                              className="p-1 rounded hover:bg-stone-100 text-stone-500 disabled:opacity-30 cursor-pointer"
                              title="向前移"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === photos.length - 1}
                              onClick={() => handleMovePhoto(idx, 1)}
                              className="p-1 rounded hover:bg-stone-100 text-stone-500 disabled:opacity-30 cursor-pointer"
                              title="向后移"
                            >
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRotatePhoto(p.id)}
                          className="p-1 rounded hover:bg-stone-100 text-stone-600 cursor-pointer"
                          title="旋转 90°（如果照片横了请点此转正）"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemovePhoto(p.id)}
                          className="p-1 rounded hover:bg-rose-50 text-rose-500 cursor-pointer"
                          title="移除此照片"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <img
                      src={p.previewUrl}
                      alt={`第 ${idx + 1} 页预览`}
                      className="w-full h-36 object-contain rounded-lg bg-stone-50"
                    />
                  </div>
                ))}
              </div>
            )}

            {/* OCR Options & Trigger Button */}
            {photos.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="flex items-center gap-2 text-xs text-stone-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={filterPinyin}
                    onChange={(e) => setFilterPinyin(e.target.checked)}
                    className="accent-emerald-600"
                  />
                  自动过滤华小课本头顶汉语拼音与页码
                </label>

                <button
                  type="button"
                  disabled={ocrStatus?.loading}
                  onClick={handleRunOcr}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold bg-slate-900 hover:bg-slate-800 text-white shadow-sm transition cursor-pointer disabled:opacity-60"
                >
                  {ocrStatus?.loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                      正在识别课文…
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 text-amber-300" />
                      一键解析 {photos.length} 张照片成课文
                    </>
                  )}
                </button>
              </div>
            )}

            {ocrStatus && (
              <div
                className={`p-3 rounded-xl text-xs sm:text-sm flex items-center gap-2 ${
                  ocrStatus.error
                    ? 'bg-rose-50 border border-rose-200 text-rose-800'
                    : ocrStatus.loading
                    ? 'bg-white border border-emerald-200 text-slate-700'
                    : 'bg-emerald-100/80 border border-emerald-300 text-emerald-950'
                }`}
              >
                {ocrStatus.error && <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />}
                {ocrStatus.loading && <Loader2 className="w-4 h-4 shrink-0 animate-spin text-emerald-600" />}
                <span>{ocrStatus.message}</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-600 mb-1">
                文章标题（可自动提取或留空自动按日期命名）
              </label>
              <input
                type="text"
                placeholder="例如：匆匆（第一段）/ 课本第12课"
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
              识别出的课文正文（可在此直接修改个别错别字或删减不需背诵的段落）*
            </label>
            <textarea
              rows={7}
              required
              placeholder="拍照点击「一键解析」后，课文会自动出现在这里；也可以直接手动粘贴……"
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
              onClick={closeEditor}
              className="px-4 py-2 rounded-xl text-sm font-medium bg-stone-100 hover:bg-stone-200 text-slate-700 cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!editing.content.trim()}
              className="px-5 py-2.5 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-40"
            >
              保存并开始背诵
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
                    onClick={() => {
                      clearPhotos(photos);
                      setPhotos([]);
                      setOcrStatus(null);
                      setEditing(art);
                    }}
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
