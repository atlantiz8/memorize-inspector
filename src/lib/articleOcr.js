import { gradioUploadBlob, gradioCallEndpoint } from './gradioRest';
import { enhanceDocumentPixels, suggestArticleCropFromPixels } from './imageEnhancer';

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/;
const PINYIN_TONE_RE = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]/i;
const PURE_LATIN_PINYIN_LINE_RE = /^[a-zA-ZāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüÜvV0-5\s,.'’\-?!;:()]+$/;
const PAGE_NUMBER_RE = /^(?:[-—–_\s]*\d{1,4}[-—–_\s]*|第\s*\d+\s*[页頁]|page\s*\d+)$/i;

export const MAX_ARTICLE_IMAGES = 3;

const RAPID_OCR_SPACE = 'https://rapidai-rapidocrv3.hf.space';

/**
 * Load an image File/Blob, apply optional rotation (0/90/180/270), resize max
 * side to <= 1600px, compute an auto-suggested main-article crop box (excluding
 * side-notes & spine shadows), and render the cropped + shadow-enhanced OCR Blob.
 */
export async function preparePhotoWithAutoCrop(
  fileOrBlob,
  rotationDeg = 0,
  autoEnhance = true,
  maxSide = 1600
) {
  const bitmapUrl = URL.createObjectURL(fileOrBlob);
  try {
    const img = await loadImageElement(bitmapUrl);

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

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((normRot * Math.PI) / 180);
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    const baseImgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const suggestedCrop = suggestArticleCropFromPixels(
      baseImgData.data,
      canvas.width,
      canvas.height
    );

    const baseBlob = await canvasToJpegBlob(canvas, 0.9);
    const baseUrl = URL.createObjectURL(baseBlob);

    const rendered = await renderCroppedEnhancedBlob(
      baseUrl,
      suggestedCrop,
      autoEnhance
    );

    return {
      baseBlob,
      baseUrl,
      baseWidth: canvas.width,
      baseHeight: canvas.height,
      suggestedCrop,
      crop: { ...suggestedCrop },
      blob: rendered.blob,
      previewUrl: rendered.previewUrl,
    };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

/**
 * Given an oriented `baseUrl`, percentage `crop` `{ x, y, width, height }`, and
 * `autoEnhance` flag, extract the cropped region and optionally run local
 * illumination shadow-removal + unsharp contrast enhancement.
 */
export async function renderCroppedEnhancedBlob(baseUrl, crop, autoEnhance = true) {
  const img = await loadImageElement(baseUrl);
  const fullW = img.naturalWidth || img.width;
  const fullH = img.naturalHeight || img.height;

  const xPct = Math.max(0, Math.min(95, Number(crop?.x ?? 0)));
  const yPct = Math.max(0, Math.min(95, Number(crop?.y ?? 0)));
  const wPct = Math.max(5, Math.min(100 - xPct, Number(crop?.width ?? 100)));
  const hPct = Math.max(5, Math.min(100 - yPct, Number(crop?.height ?? 100)));

  const sx = Math.round((xPct / 100) * fullW);
  const sy = Math.round((yPct / 100) * fullH);
  const sw = Math.max(16, Math.round((wPct / 100) * fullW));
  const sh = Math.max(16, Math.round((hPct / 100) * fullH));

  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, sw, sh);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

  if (autoEnhance) {
    const imgData = ctx.getImageData(0, 0, sw, sh);
    const cleaned = enhanceDocumentPixels(imgData.data, sw, sh);
    ctx.putImageData(new ImageData(cleaned, sw, sh), 0, 0);
  }

  const blob = await canvasToJpegBlob(canvas, 0.88);
  const previewUrl = URL.createObjectURL(blob);
  return { blob, previewUrl, width: sw, height: sh };
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('无法读取所选图片'));
    el.src = src;
  });
}

function canvasToJpegBlob(canvas, quality = 0.88) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('图片处理失败'))),
      'image/jpeg',
      quality
    );
  });
}

/**
 * Estimate visual character width (in Chinese `em` units) of an OCR text line.
 * CJK & fullwidth punctuation count as 1.0 em; ASCII digits/letters count as 0.5 em.
 */
export function estimateLineEm(str = '') {
  let em = 0;
  for (const ch of str) {
    if (/[\u0020-\u007e]/.test(ch)) {
      em += 0.5;
    } else {
      em += 1.0;
    }
  }
  return em;
}

function appendMissingPeriodIfNeeded(paragraphText, isProse) {
  if (!isProse || !paragraphText) return paragraphText;
  // Faint hollow Chinese periods '。' on gray paper are frequently dropped at paragraph ends
  if (!/[，。！？!?；;：:…—”’）》】]$/.test(paragraphText) && CJK_RE.test(paragraphText.slice(-1))) {
    return `${paragraphText}。`;
  }
  return paragraphText;
}

/**
 * Clean raw OCR rows across 1..3 pages into { suggestedTitle, content }.
 * Reconstructs natural Chinese prose paragraphs (记叙文/课文) using:
 *  1) Short paragraph-ending tail lines (compared against 85th-percentile full line width)
 *  2) First-line 2-em indentation (`首行缩进两格`) after terminal punctuation
 *  3) Preserves line-by-line structure for poetry / short verses
 */
export function cleanOcrPagesToArticle(pagesRows = [], { filterPinyin = true } = {}) {
  const allCleanLines = [];

  for (const rows of pagesRows) {
    for (const item of rows || []) {
      const text = (typeof item === 'string' ? item : item?.text || '').trim();
      const score = typeof item === 'object' && item?.score != null ? Number(item.score) : 1;

      if (!text || score < 0.5) continue;
      if (PAGE_NUMBER_RE.test(text)) continue;

      if (filterPinyin && !CJK_RE.test(text)) {
        if (PINYIN_TONE_RE.test(text) || PURE_LATIN_PINYIN_LINE_RE.test(text)) {
          continue;
        }
      }

      // Remove spaces injected between adjacent CJK chars
      let normalized = text;
      while (/([\u3400-\u9fff])\s+([\u3400-\u9fff])/.test(normalized)) {
        normalized = normalized.replace(/([\u3400-\u9fff])\s+([\u3400-\u9fff])/g, '$1$2');
      }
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

  const first = allCleanLines[0];
  if (
    allCleanLines.length >= 2 &&
    CJK_RE.test(first) &&
    first.length >= 2 &&
    first.length <= 20 &&
    !/[，。！？!?；;：:、]$/.test(first)
  ) {
    suggestedTitle = first;
    bodyLines = allCleanLines.slice(1);
  }

  if (bodyLines.length === 0) {
    return { suggestedTitle: '', content: first };
  }

  const lineEms = bodyLines.map(estimateLineEm);
  const sortedEms = [...lineEms].sort((a, b) => a - b);
  const p85Em = sortedEms[Math.min(sortedEms.length - 1, Math.floor(sortedEms.length * 0.85))];
  const medianEm = sortedEms[Math.floor(sortedEms.length * 0.5)];

  // Short-line text (classical/modern poetry): keep every line break intact!
  const isProse = p85Em >= 17 && medianEm >= 15;
  if (!isProse) {
    return {
      suggestedTitle,
      content: bodyLines.join('\n'),
    };
  }

  const shortTailThreshold = p85Em * 0.84; // e.g., <= 21.4 em when full line is 25.5 em
  const paragraphs = [];
  let currentPara = '';

  for (let i = 0; i < bodyLines.length; i++) {
    const line = bodyLines[i];
    const em = lineEms[i];
    const isLastLine = i === bodyLines.length - 1;

    currentPara += line;

    if (isLastLine) {
      paragraphs.push(appendMissingPeriodIfNeeded(currentPara, true));
      currentPara = '';
      continue;
    }

    // Condition 1: Current line is visibly shorter than full margin width -> end of paragraph!
    if (em <= shortTailThreshold) {
      paragraphs.push(appendMissingPeriodIfNeeded(currentPara, true));
      currentPara = '';
      continue;
    }

    // Condition 2: Current full-width line ends with terminal punctuation (。！？”)
    // AND next line is ~1.2..3.6 em narrower than full width (`首行缩进两格` indent)
    const endsWithSentenceStop = /[。！？!?”’…]$/.test(line);
    const nextEm = lineEms[i + 1];
    const afterNextEm = i + 2 < bodyLines.length ? lineEms[i + 2] : p85Em;

    const nextLooksIndented =
      (nextEm <= p85Em - 0.9 || nextEm <= em - 0.9) &&
      nextEm >= p85Em - 4.5 &&
      afterNextEm >= nextEm + 0.8;

    if (endsWithSentenceStop && nextLooksIndented) {
      paragraphs.push(currentPara);
      currentPara = '';
    }
  }

  if (currentPara) {
    paragraphs.push(appendMissingPeriodIfNeeded(currentPara, true));
  }

  return {
    suggestedTitle,
    content: paragraphs.join('\n\n'),
  };
}

/**
 * Primary Cloud OCR: Stateless zero-cookie PP-OCRv6 call to RapidAI/RapidOCRv3.
 */
async function ocrSingleImageWithRapidOcr(imageBlob, pageNum = 1) {
  const fileData = await gradioUploadBlob(
    RAPID_OCR_SPACE,
    imageBlob,
    `page-${pageNum}.jpg`
  );

  const output = await gradioCallEndpoint(RAPID_OCR_SPACE, 'get_ocr_result', [
    fileData,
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

  const tableRows = output?.[1]?.data || [];
  return tableRows.map((row) => ({
    index: row[0],
    text: String(row[1] ?? ''),
    score: Number(row[2] ?? 1),
  }));
}

/**
 * Automatic On-Device Browser WASM Fallback (Tesseract.js chi_sim)
 * Runs 100% locally inside the tablet browser if *.hf.space is blocked by ISP/firewall/Safari!
 */
let tesseractWorkerPromise = null;

async function getLocalTesseractWorker(onProgress) {
  if (!tesseractWorkerPromise) {
    tesseractWorkerPromise = (async () => {
      const tesseractCdnUrl = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/+esm';
      const mod = await import(/* @vite-ignore */ tesseractCdnUrl);
      const createWorker = mod.createWorker || mod.default?.createWorker;
      const worker = await createWorker('chi_sim', 1, {
        logger: (m) => {
          if (m.status === 'recognizing text' && onProgress) {
            onProgress(Math.round((m.progress || 0) * 100));
          }
        },
      });
      return worker;
    })().catch((err) => {
      tesseractWorkerPromise = null;
      throw err;
    });
  }
  return tesseractWorkerPromise;
}

async function ocrSingleImageLocally(imageBlob, onSubProgress) {
  const worker = await getLocalTesseractWorker(onSubProgress);
  const { data } = await worker.recognize(imageBlob);
  const lines = (data?.lines || []).length > 0
    ? data.lines.map((l, idx) => ({
        index: idx,
        text: (l.text || '').trim(),
        score: (l.confidence ?? 80) / 100,
      }))
    : (data?.text || '')
        .split(/\r?\n/)
        .map((t, idx) => ({ index: idx, text: t.trim(), score: 0.85 }));

  return lines.filter((l) => l.text);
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
      mode: 'cors',
      credentials: 'omit',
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
 * Uses stateless zero-cookie PP-OCRv6 first, and automatically falls back to
 * on-device WASM OCR (Tesseract chi_sim) if cloud fetch is blocked!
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
  let useLocalFallback = false;

  for (let idx = 0; idx < items.length; idx++) {
    if (!useLocalFallback) {
      onProgress?.({
        current: idx + 1,
        total: items.length,
        message: `正在识别第 ${idx + 1} / ${items.length} 张照片中的中文课文 (PP-OCRv6)…`,
      });
      try {
        const rows = await ocrSingleImageWithRapidOcr(items[idx].blob, idx + 1);
        pagesRows.push(rows);
        continue;
      } catch (cloudErr) {
        console.warn('Cloud RapidOCR failed, falling back to on-device WASM OCR:', cloudErr);
        useLocalFallback = true;
      }
    }

    onProgress?.({
      current: idx + 1,
      total: items.length,
      message: `云端直连受限，正在用设备本地引擎识别第 ${idx + 1} / ${items.length} 张照片（首次加载中文字库需数秒）…`,
    });
    const localRows = await ocrSingleImageLocally(items[idx].blob, (pct) => {
      onProgress?.({
        current: idx + 1,
        total: items.length,
        message: `正在本地识别第 ${idx + 1} / ${items.length} 张照片 (${pct}%)…`,
      });
    });
    pagesRows.push(localRows);
  }

  return cleanOcrPagesToArticle(pagesRows, { filterPinyin });
}
