import { Client, handle_file } from '@gradio/client';

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/;
const PINYIN_TONE_RE = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]/i;
const PURE_LATIN_PINYIN_LINE_RE = /^[a-zA-ZāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüÜvV0-5\s,.'’\-?!;:()]+$/;
const PAGE_NUMBER_RE = /^(?:[-—–_\s]*\d{1,4}[-—–_\s]*|第\s*\d+\s*[页頁]|page\s*\d+)$/i;

export const MAX_ARTICLE_IMAGES = 3;

let cachedRapidOcrClient = null;

async function getRapidOcrClient() {
  if (!cachedRapidOcrClient) {
    cachedRapidOcrClient = await Client.connect('RapidAI/RapidOCRv3');
  }
  return cachedRapidOcrClient;
}

/**
 * Load an image File/Blob, apply optional rotation (0/90/180/270), resize max
 * side to <= 1800px so 12MP tablet camera photos upload fast while staying crisp,
 * and return { blob, previewUrl, width, height }.
 */
export async function preprocessCameraImage(fileOrBlob, rotationDeg = 0, maxSide = 1800) {
  const bitmapUrl = URL.createObjectURL(fileOrBlob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法读取所选图片'));
      el.src = bitmapUrl;
    });

    const normRot = ((rotationDeg % 360) + 360) % 360;
    const swapAxes = normRot === 90 || normRot === 270;

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const scale = Math.min(1, maxSide / Math.max(srcW, srcH));

    const drawW = Math.max(1, Math.round(srcW * scale));
    const drawH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = swapAxes ? drawH : drawW;
    canvas.height = swapAxes ? drawW : drawH;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((normRot * Math.PI) / 180);
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    const jpegBlob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('图片压缩失败'))),
        'image/jpeg',
        0.88
      );
    });

    const previewUrl = URL.createObjectURL(jpegBlob);
    return {
      blob: jpegBlob,
      previewUrl,
      width: canvas.width,
      height: canvas.height,
    };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

/**
 * Clean raw OCR rows across 1..3 pages into { suggestedTitle, content }.
 * Filters Malaysian Chinese textbook Pinyin ruby lines & page numbers when enabled.
 */
export function cleanOcrPagesToArticle(pagesRows = [], { filterPinyin = true } = {}) {
  const allCleanLines = [];

  for (const rows of pagesRows) {
    for (const item of rows || []) {
      const text = (typeof item === 'string' ? item : item?.text || '').trim();
      const score = typeof item === 'object' && item?.score != null ? Number(item.score) : 1;

      if (!text || score < 0.52) continue;
      if (PAGE_NUMBER_RE.test(text)) continue;

      if (filterPinyin && !CJK_RE.test(text)) {
        // Line has zero Chinese characters: skip if it's Pinyin ruby text or stray symbols
        if (PINYIN_TONE_RE.test(text) || PURE_LATIN_PINYIN_LINE_RE.test(text)) {
          continue;
        }
      }

      // Normalize stray spaces between adjacent Chinese characters introduced by OCR boxes
      const normalized = text.replace(/([\u3400-\u9fff])\s+([\u3400-\u9fff])/g, '$1$2');
      if (normalized) {
        allCleanLines.push(normalized);
      }
    }
  }

  if (allCleanLines.length === 0) {
    return { suggestedTitle: '', content: '' };
  }

  let suggestedTitle = '';
  let bodyLines = allCleanLines;

  // Heuristic: if first line is short (2..18 chars) and doesn't end with sentence punctuation, treat as title
  const first = allCleanLines[0];
  if (
    allCleanLines.length >= 2 &&
    CJK_RE.test(first) &&
    first.length >= 2 &&
    first.length <= 18 &&
    !/[，。！？!?；;：:、]$/.test(first)
  ) {
    suggestedTitle = first;
    bodyLines = allCleanLines.slice(1);
  }

  // Merge hard-wrapped textbook prose lines while preserving poem lines and paragraphs
  const mergedParagraphs = [];
  let buffer = '';

  for (let i = 0; i < bodyLines.length; i++) {
    const line = bodyLines[i];
    if (!buffer) {
      buffer = line;
      continue;
    }

    const endsWithClausePunct = /[，。！？!?；;：:”’》…]$/.test(buffer);
    const endsWithFullStop = /[。！？!?”’]$/.test(buffer);

    if (!endsWithClausePunct && buffer.length >= 12) {
      // Likely wrapped mid-sentence at textbook margin
      buffer += line;
    } else if (!endsWithFullStop && buffer.length >= 16 && line.length >= 10) {
      // Wrapped prose clause ending in comma
      buffer += line;
    } else {
      mergedParagraphs.push(buffer);
      buffer = line;
    }
  }
  if (buffer) {
    mergedParagraphs.push(buffer);
  }

  return {
    suggestedTitle,
    content: mergedParagraphs.join('\n'),
  };
}

/**
 * Run PP-OCRv6 via RapidAI/RapidOCRv3 on a single preprocessed JPEG Blob.
 */
async function ocrSingleImageWithRapidOcr(imageBlob) {
  const client = await getRapidOcrClient();
  const out = await client.predict('/get_ocr_result', [
    handle_file(imageBlob),
    0.5,
    0.5,
    1.6,
    2000,
    736,
    'min',
    'True',
    'onnxruntime',
    'ch',
    'small',
    'PP-OCRv6',
    'onnxruntime',
    'ch',
    'mobile',
    'PP-OCRv4',
    'onnxruntime',
    'ch',
    'small',
    'PP-OCRv6',
    'No',
    ['use_det', 'use_cls', 'use_rec'],
  ]);

  const tableRows = out?.data?.[1]?.data || [];
  return tableRows.map((row) => ({
    index: row[0],
    text: String(row[1] ?? ''),
    score: Number(row[2] ?? 1),
  }));
}

/**
 * Optional Gemini Vision OCR when user supplies a free Google AI Studio API key in Settings.
 */
async function ocrImagesWithGemini(imageBlobs, apiKey, { filterPinyin = true } = {}) {
  const parts = [];
  for (const blob of imageBlobs) {
    const buf = await blob.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    parts.push({
      inline_data: {
        mime_type: blob.type || 'image/jpeg',
        data: btoa(binary),
      },
    });
  }

  parts.push({
    text: [
      '请按顺序把这几张课本/文章照片中的中文课文完整提取出来。',
      filterPinyin ? '忽略头顶注音/汉语拼音、页码、插图说明与练习题号。' : '忽略页码与无关杂讯。',
      '请严格以 JSON 格式返回：{"title": "文章标题(若无则留空)", "content": "完整简体中文正文(保留自然分段)"}',
    ].join(''),
  });

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey.trim())}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    }
  );

  if (!res.ok) {
    throw new Error(`Gemini OCR HTTP ${res.status}`);
  }
  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  const parsed = JSON.parse(rawText);
  return {
    suggestedTitle: (parsed.title || '').trim(),
    content: (parsed.content || '').trim(),
  };
}

/**
 * Parse 1..3 preprocessed camera images into an article { suggestedTitle, content }.
 */
export async function parseArticleFromImages(
  imageItems,
  { filterPinyin = true, geminiApiKey = '', onProgress } = {}
) {
  const items = (imageItems || []).slice(0, MAX_ARTICLE_IMAGES);
  if (items.length === 0) {
    throw new Error('请先拍照或选择至少 1 张课文照片');
  }

  if (geminiApiKey && geminiApiKey.trim()) {
    onProgress?.({ current: 1, total: items.length, message: '正在使用 Gemini 视觉模型精准提取课文…' });
    return ocrImagesWithGemini(
      items.map((it) => it.blob),
      geminiApiKey,
      { filterPinyin }
    );
  }

  const pagesRows = [];
  for (let idx = 0; idx < items.length; idx++) {
    onProgress?.({
      current: idx + 1,
      total: items.length,
      message: `正在识别第 ${idx + 1} / ${items.length} 张照片中的中文课文 (PP-OCRv6)…`,
    });
    const rows = await ocrSingleImageWithRapidOcr(items[idx].blob);
    pagesRows.push(rows);
  }

  return cleanOcrPagesToArticle(pagesRows, { filterPinyin });
}
