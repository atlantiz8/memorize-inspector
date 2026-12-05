import React, { useEffect, useState } from 'react';
import {
  Mic,
  BookOpen,
  ClipboardCheck,
  Settings,
  Trash2,
  Headphones,
  Flame,
  CheckCircle2,
  Camera,
} from 'lucide-react';
import ReciteArena from './components/ReciteArena';
import ArticleLibrary from './components/ArticleLibrary';
import ParentReviewModal from './components/ParentReviewModal';
import SettingsModal from './components/SettingsModal';
import {
  loadArticles,
  saveArticles,
  loadSettings,
  saveSettings,
  listAttempts,
  saveAttemptRecord,
  deleteAttemptRecord,
  decodeShareAssignmentFromHash,
} from './lib/storage';

function computeStreakDays(attempts) {
  if (!attempts || attempts.length === 0) return 0;
  const daySet = new Set(
    attempts.map((a) => new Date(a.createdAt).toDateString())
  );
  let streak = 0;
  const cursor = new Date();
  // If not yet done today, check starting from yesterday so streak isn't shown as 0 mid-day
  if (!daySet.has(cursor.toDateString())) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (daySet.has(cursor.toDateString())) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export default function App() {
  const [articles, setArticles] = useState(() => loadArticles());
  const [selectedArticleId, setSelectedArticleId] = useState(
    () => loadArticles()[0]?.id || ''
  );
  const [settings, setSettings] = useState(() => loadSettings());
  const [attempts, setAttempts] = useState([]);
  const [activeTab, setActiveTab] = useState('recite'); // 'recite' | 'library' | 'history'
  const [reviewAttempt, setReviewAttempt] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [autoOpenCamera, setAutoOpenCamera] = useState(false);

  // Load saved IndexedDB attempts
  useEffect(() => {
    listAttempts()
      .then((list) => setAttempts(list))
      .catch(() => {});
  }, []);

  // Handle #assign=... URL link shared by parent
  useEffect(() => {
    const importFromHash = () => {
      const shared = decodeShareAssignmentFromHash(window.location.hash);
      if (!shared) return;
      setArticles((prev) => {
        const existing = prev.find(
          (a) => a.title === shared.title && a.content === shared.content
        );
        if (existing) {
          setSelectedArticleId(existing.id);
          return prev;
        }
        const created = {
          id: `shared-${Date.now()}`,
          title: shared.title,
          category: shared.category || '家长布置',
          content: shared.content,
          createdAt: new Date().toISOString(),
        };
        const updated = [created, ...prev];
        saveArticles(updated);
        setSelectedArticleId(created.id);
        return updated;
      });
      setActiveTab('recite');
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    };

    importFromHash();
    window.addEventListener('hashchange', importFromHash);
    return () => window.removeEventListener('hashchange', importFromHash);
  }, []);

  const currentArticle =
    articles.find((a) => a.id === selectedArticleId) || articles[0];

  const handleSaveSettings = (next) => {
    setSettings(next);
    saveSettings(next);
  };

  const handleSaveArticle = (article) => {
    setArticles((prev) => {
      const idx = prev.findIndex((a) => a.id === article.id);
      const next =
        idx >= 0
          ? prev.map((a) => (a.id === article.id ? article : a))
          : [article, ...prev];
      saveArticles(next);
      return next;
    });
    setSelectedArticleId(article.id);
    setActiveTab('recite');
  };

  const handleDeleteArticle = (id) => {
    setArticles((prev) => {
      const next = prev.filter((a) => a.id !== id);
      saveArticles(next);
      if (selectedArticleId === id && next[0]) {
        setSelectedArticleId(next[0].id);
      }
      return next;
    });
  };

  const handleCompleteAttempt = async (attempt) => {
    try {
      await saveAttemptRecord(attempt);
      const refreshed = await listAttempts();
      setAttempts(refreshed);
    } catch {
      setAttempts((prev) => [attempt, ...prev]);
    }
    setReviewAttempt(attempt);
  };

  const handleDeleteAttempt = async (id) => {
    await deleteAttemptRecord(id).catch(() => {});
    setAttempts((prev) => prev.filter((a) => a.id !== id));
  };

  const todayDone = attempts.some(
    (a) => new Date(a.createdAt).toDateString() === new Date().toDateString()
  );
  const streak = computeStreakDays(attempts);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-stone-200/80">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold text-lg shadow-xs">
              背
            </div>
            <div className="hidden sm:block">
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 leading-tight">
                背诵小督察
              </h1>
              <p className="text-[11px] text-stone-500 hidden sm:block">
                大马华语友好 · 免家长盯屏的每日中文背诵助手
              </p>
            </div>
          </div>

          {/* Navigation Pills */}
          <nav className="flex items-center gap-1 bg-stone-100 p-1 rounded-xl min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('recite')}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-sm font-semibold whitespace-nowrap transition cursor-pointer ${
                activeTab === 'recite'
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-stone-600 hover:text-slate-900'
              }`}
            >
              <Mic className="w-4 h-4 hidden sm:block" />
              <span>背诵</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('library')}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-sm font-semibold whitespace-nowrap transition cursor-pointer ${
                activeTab === 'library'
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-stone-600 hover:text-slate-900'
              }`}
            >
              <BookOpen className="w-4 h-4 hidden sm:block" />
              <span>课文 ({articles.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-sm font-semibold whitespace-nowrap transition cursor-pointer ${
                activeTab === 'history'
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-stone-600 hover:text-slate-900'
              }`}
            >
              <ClipboardCheck className="w-4 h-4 hidden sm:block" />
              <span>家长检查</span>
              {attempts.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[11px] bg-emerald-100 text-emerald-800">
                  {attempts.length}
                </span>
              )}
            </button>
          </nav>

          {/* Right Streak & Settings */}
          <div className="flex items-center gap-2 shrink-0">
            <div
              className={`hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${
                todayDone
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
              title="每日打卡状态"
            >
              {todayDone ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" /> 今日已打卡
                </>
              ) : (
                <>
                  <Flame className="w-3.5 h-3.5" /> 今日待背
                </>
              )}
              {streak > 0 && <span>· 连背 {streak} 天</span>}
            </div>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="p-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-100 text-slate-700 transition cursor-pointer"
              title="语音引擎与容错设置"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-6">
        {activeTab === 'recite' && currentArticle && (
          <div className="space-y-4">
            {/* Quick Article Switcher Pill Bar + 1-Tap Camera Button */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 overflow-x-auto pb-1 min-w-0">
                <span className="hidden sm:inline text-xs font-medium text-stone-500 shrink-0">
                  当前篇目：
                </span>
                {articles.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => setSelectedArticleId(art.id)}
                    className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap border transition cursor-pointer ${
                      art.id === currentArticle.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-stone-600 border-stone-200 hover:border-stone-300'
                    }`}
                  >
                    {art.title}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  setAutoOpenCamera(true);
                  setActiveTab('library');
                }}
                className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs transition cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" /> 拍课本导入
              </button>
            </div>

            <ReciteArena
              article={currentArticle}
              settings={settings}
              onCompleteAttempt={handleCompleteAttempt}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          </div>
        )}

        {activeTab === 'library' && (
          <ArticleLibrary
            articles={articles}
            selectedId={currentArticle?.id}
            attempts={attempts}
            settings={settings}
            autoOpenCamera={autoOpenCamera}
            onClearAutoOpenCamera={() => setAutoOpenCamera(false)}
            onSelectArticle={(id) => {
              setSelectedArticleId(id);
              setActiveTab('recite');
            }}
            onSaveArticle={handleSaveArticle}
            onDeleteArticle={handleDeleteArticle}
          />
        )}

        {activeTab === 'history' && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                📋 家长免盯屏检查记录
              </h2>
              <p className="text-xs sm:text-sm text-stone-500">
                孩子自己背完后，您随时点开记录，花几秒钟只听系统标红/标黄的错漏录音即可验收。
              </p>
            </div>

            {attempts.length === 0 ? (
              <div className="bg-white rounded-2xl border border-stone-200 p-10 text-center space-y-2">
                <p className="text-stone-500 font-medium">还没有背诵记录哦</p>
                <p className="text-xs text-stone-400">
                  去「背诵」页面完成第一次背诵后，这里会自动保存详细评分与分段录音。
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {attempts.map((att) => {
                  const r = att.report || {};
                  const passed = (r.accuracyPct || 0) >= 90 && (r.peekCount || 0) <= 2;
                  return (
                    <div
                      key={att.id}
                      className="bg-white rounded-2xl border border-stone-200/90 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs hover:border-stone-300 transition"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                              passed
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            准确率 {r.accuracyPct}%
                          </span>
                          <h3 className="font-bold text-slate-900 font-serif-sc text-base sm:text-lg">
                            {att.articleTitle}
                          </h3>
                          <span className="text-xs text-stone-400">
                            {new Date(att.createdAt).toLocaleString('zh-CN', {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-stone-600">
                          <span>
                            正确 <b>{r.correct}</b>/{r.total} 字
                          </span>
                          <span className={r.errors > 0 ? 'text-rose-600 font-semibold' : ''}>
                            漏/错 {r.errors} 字
                          </span>
                          <span className={r.peekCount > 0 ? 'text-amber-700 font-semibold' : ''}>
                            偷看提示 {r.peekCount} 次
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setReviewAttempt(att)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-slate-900 hover:bg-slate-800 text-white transition cursor-pointer"
                        >
                          <Headphones className="w-4 h-4 text-emerald-400" />
                          查看详情 & 听录音
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAttempt(att.id)}
                          className="p-2 rounded-xl hover:bg-rose-50 text-stone-400 hover:text-rose-600 transition cursor-pointer"
                          title="删除此记录"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Modals */}
      {reviewAttempt && (
        <ParentReviewModal
          attempt={reviewAttempt}
          onClose={() => setReviewAttempt(null)}
          onRetry={() => {
            const artId = reviewAttempt.articleId;
            setReviewAttempt(null);
            if (articles.some((a) => a.id === artId)) {
              setSelectedArticleId(artId);
            }
            setActiveTab('recite');
          }}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onSave={handleSaveSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
