import { describe, it, expect } from 'vitest';
import { cleanOcrPagesToArticle, MAX_ARTICLE_IMAGES } from '../articleOcr';
import { resolveGradioBaseUrl } from '../gradioRest';

describe('Camera Photo-to-Article OCR Cleaner', () => {
  it('resolves Hugging Face Space IDs directly to .hf.space URLs without extra API calls', () => {
    expect(resolveGradioBaseUrl('voidful/blackbear-asr-demo')).toBe(
      'https://voidful-blackbear-asr-demo.hf.space'
    );
    expect(resolveGradioBaseUrl('RapidAI/RapidOCRv3')).toBe(
      'https://rapidai-rapidocrv3.hf.space'
    );
  });
  it('enforces max 3 images constant', () => {
    expect(MAX_ARTICLE_IMAGES).toBe(3);
  });

  it('filters Malaysian textbook Pinyin ruby lines and page numbers across 3 pages', () => {
    const page1 = [
      { text: '游子吟', score: 0.99 },
      { text: 'cí mǔ shǒu zhōng xiàn', score: 0.96 },
      { text: '慈母手中线，', score: 0.99 },
      { text: 'yóu zǐ shēn shàng yī', score: 0.95 },
      { text: '游子身上衣。', score: 0.99 },
      { text: '- 12 -', score: 0.91 },
    ];
    const page2 = [
      { text: 'lín xíng mì mì féng', score: 0.94 },
      { text: '临行密密缝，', score: 0.99 },
      { text: '意恐迟迟归。', score: 0.98 },
      { text: '第 13 页', score: 0.95 },
    ];
    const page3 = [
      { text: '谁言寸草心，', score: 0.99 },
      { text: '报得三春晖。', score: 0.99 },
    ];

    const res = cleanOcrPagesToArticle([page1, page2, page3], {
      filterPinyin: true,
    });

    expect(res.suggestedTitle).toBe('游子吟');
    expect(res.content).toBe(
      ['慈母手中线，', '游子身上衣。', '临行密密缝，', '意恐迟迟归。', '谁言寸草心，', '报得三春晖。'].join('\n')
    );
  });

  it('merges hard-wrapped textbook prose lines cleanly', () => {
    const page1 = [
      { text: '匆匆', score: 0.99 },
      { text: '燕子去了，有再来的时候；杨柳枯', score: 0.99 },
      { text: '了，有再青的时候；桃花谢了，有再开的时候。', score: 0.99 },
    ];

    const res = cleanOcrPagesToArticle([page1]);
    expect(res.suggestedTitle).toBe('匆匆');
    expect(res.content).toBe(
      '燕子去了，有再来的时候；杨柳枯了，有再青的时候；桃花谢了，有再开的时候。'
    );
  });
});
