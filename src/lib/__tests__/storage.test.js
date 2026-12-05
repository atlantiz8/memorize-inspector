import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { loadArticles } from '../storage';

function stubStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  vi.stubGlobal('localStorage', {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
  });
  return data;
}

const titles = (articles) => articles.map((a) => a.title);

describe('loadArticles', () => {
  beforeEach(() => vi.unstubAllGlobals());
  afterEach(() => vi.unstubAllGlobals());

  it('starts a new library with 游子吟 and 静夜思', () => {
    stubStorage();
    expect(titles(loadArticles())).toEqual(['游子吟 · 孟郊', '静夜思 · 李白']);
  });

  it('swaps the old samples in a saved library once and keeps the parent’s own articles', () => {
    const old = [
      { id: 'sample-youziyin', title: '游子吟 · 孟郊' },
      { id: 'sample-匆匆', title: '匆匆（节选）· 朱自清' },
      { id: 'sample-勸學', title: '明日歌 · 钱福' },
      { id: 'art-1', title: '相信【记叙文】' },
    ];
    const data = stubStorage({ mi_articles_v1: JSON.stringify(old) });
    expect(titles(loadArticles())).toEqual(['游子吟 · 孟郊', '相信【记叙文】', '静夜思 · 李白']);

    // A sample the parent deletes afterwards stays deleted
    data.set('mi_articles_v1', JSON.stringify([{ id: 'art-1', title: '相信【记叙文】' }]));
    expect(titles(loadArticles())).toEqual(['相信【记叙文】']);
  });
});
