import { RETIRED_SAMPLE_IDS, SAMPLE_ARTICLES, SAMPLES_VERSION } from './sampleArticles';

const ARTICLES_KEY = 'mi_articles_v1';
const SETTINGS_KEY = 'mi_settings_v1';
const SAMPLES_VERSION_KEY = 'mi_samples_version';
const DB_NAME = 'memorize_inspector_db';
const DB_VERSION = 1;
const ATTEMPTS_STORE = 'attempts';

export const DEFAULT_SETTINGS = {
  geminiApiKey: '',
  peekCharCount: 3,
  showPinyinOnHint: true,
  matchOptions: {
    ignoreTones: true,
    retroflexMerger: true,
    nasalMerger: true,
    nlMerger: false,
    hfMerger: false,
  },
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      matchOptions: {
        ...DEFAULT_SETTINGS.matchOptions,
        ...(parsed.matchOptions || {}),
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadArticles() {
  try {
    const raw = localStorage.getItem(ARTICLES_KEY);
    if (!raw) {
      saveArticles(SAMPLE_ARTICLES);
      localStorage.setItem(SAMPLES_VERSION_KEY, String(SAMPLES_VERSION));
      return SAMPLE_ARTICLES;
    }
    let articles = JSON.parse(raw);
    if (Number(localStorage.getItem(SAMPLES_VERSION_KEY) || 1) < SAMPLES_VERSION) {
      // Swap the old samples for the current ones; the parent's own articles stay
      const kept = articles.filter((a) => !RETIRED_SAMPLE_IDS.includes(a.id));
      const added = SAMPLE_ARTICLES.filter((s) => !kept.some((a) => a.id === s.id));
      articles = [...kept, ...added];
      saveArticles(articles);
      localStorage.setItem(SAMPLES_VERSION_KEY, String(SAMPLES_VERSION));
    }
    return articles;
  } catch {
    return SAMPLE_ARTICLES;
  }
}

export function saveArticles(articles) {
  localStorage.setItem(ARTICLES_KEY, JSON.stringify(articles));
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ATTEMPTS_STORE)) {
        const store = db.createObjectStore(ATTEMPTS_STORE, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
        store.createIndex('articleId', 'articleId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveAttemptRecord(attempt) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ATTEMPTS_STORE, 'readwrite');
    tx.objectStore(ATTEMPTS_STORE).put(attempt);
    tx.oncomplete = () => resolve(attempt);
    tx.onerror = () => reject(tx.error);
  });
}

export async function listAttempts() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ATTEMPTS_STORE, 'readonly');
    const req = tx.objectStore(ATTEMPTS_STORE).getAll();
    req.onsuccess = () => {
      const items = req.result || [];
      items.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteAttemptRecord(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ATTEMPTS_STORE, 'readwrite');
    tx.objectStore(ATTEMPTS_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Encode an article into a compact URL hash so a parent can send today's
 * assignment link to their kid's tablet/phone on GitHub Pages with zero backend.
 */
export function encodeShareAssignment(article) {
  const payload = JSON.stringify({
    t: article.title,
    c: article.category || '今日背诵',
    x: article.content,
  });
  const bytes = new TextEncoder().encode(payload);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  const b64 = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const base = window.location.href.split('#')[0];
  return `${base}#assign=${b64}`;
}

export function decodeShareAssignmentFromHash(hash = window.location.hash) {
  if (!hash || !hash.includes('assign=')) return null;
  try {
    const match = hash.match(/assign=([A-Za-z0-9_-]+)/);
    if (!match) return null;
    let b64 = match[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const binary = atob(b64);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (!data.x) return null;
    return {
      title: data.t || '今日背诵课文',
      category: data.c || '家长布置',
      content: data.x,
    };
  } catch {
    return null;
  }
}
