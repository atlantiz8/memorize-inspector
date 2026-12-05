/**
 * Lightweight, stateless, zero-cookie Gradio 5 REST client for browsers & tablets.
 *
 * Avoids @gradio/client's `credentials: "include"` third-party cookie preflights,
 * extra huggingface.co host lookups, and unnamed-Blob FormData bugs on Safari/Android.
 */

export function resolveGradioBaseUrl(spaceOrUrl) {
  const raw = (spaceOrUrl || '').trim().replace(/\/+$/, '');
  if (!raw) throw new Error('Missing Space ID or URL');
  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    return raw;
  }
  // Convert "Owner/Space_Name" -> "https://owner-space-name.hf.space"
  const subdomain = raw
    .toLowerCase()
    .replace(/\//g, '-')
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return `https://${subdomain}.hf.space`;
}

/**
 * Upload a Blob/File to a Gradio 5 server using `credentials: 'omit'` and an explicit filename.
 * Returns a Gradio FileData descriptor `{ path, orig_name, mime_type, meta: { _type: 'gradio.FileData' } }`.
 */
export async function gradioUploadBlob(spaceOrUrl, blob, filename = 'upload.bin', hfToken = '') {
  const baseUrl = resolveGradioBaseUrl(spaceOrUrl);
  const mimeType = blob.type || 'application/octet-stream';
  const fileObj =
    typeof File !== 'undefined'
      ? new File([blob], filename, { type: mimeType })
      : blob;

  const form = new FormData();
  form.append('files', fileObj, filename);

  const headers = {};
  if (hfToken && hfToken.trim()) {
    headers.Authorization = `Bearer ${hfToken.trim()}`;
  }

  const res = await fetch(`${baseUrl}/gradio_api/upload`, {
    method: 'POST',
    body: form,
    headers,
    mode: 'cors',
    credentials: 'omit',
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Upload HTTP ${res.status}: ${errText.slice(0, 120)}`);
  }

  const paths = await res.json();
  if (!Array.isArray(paths) || !paths[0]) {
    throw new Error('Invalid upload response from Space');
  }

  return {
    path: paths[0],
    orig_name: filename,
    mime_type: mimeType,
    meta: { _type: 'gradio.FileData' },
  };
}

/**
 * Call a named Gradio 5 endpoint (`/gradio_api/call/<endpointName>`) and parse its SSE result.
 */
export async function gradioCallEndpoint(spaceOrUrl, endpointName, dataArray, hfToken = '') {
  const baseUrl = resolveGradioBaseUrl(spaceOrUrl);
  const cleanEndpoint = endpointName.replace(/^\/+/, '');

  const postHeaders = { 'Content-Type': 'application/json' };
  const getHeaders = {};
  if (hfToken && hfToken.trim()) {
    const auth = `Bearer ${hfToken.trim()}`;
    postHeaders.Authorization = auth;
    getHeaders.Authorization = auth;
  }

  const joinRes = await fetch(`${baseUrl}/gradio_api/call/${cleanEndpoint}`, {
    method: 'POST',
    headers: postHeaders,
    mode: 'cors',
    credentials: 'omit',
    body: JSON.stringify({ data: dataArray }),
  });

  if (!joinRes.ok) {
    const errText = await joinRes.text().catch(() => '');
    throw new Error(`Call HTTP ${joinRes.status}: ${errText.slice(0, 140)}`);
  }

  const { event_id: eventId } = await joinRes.json();
  if (!eventId) {
    throw new Error('Missing event_id from Gradio Space');
  }

  const sseRes = await fetch(`${baseUrl}/gradio_api/call/${cleanEndpoint}/${eventId}`, {
    method: 'GET',
    headers: getHeaders,
    mode: 'cors',
    credentials: 'omit',
  });

  if (!sseRes.ok) {
    const errText = await sseRes.text().catch(() => '');
    throw new Error(`Stream HTTP ${sseRes.status}: ${errText.slice(0, 140)}`);
  }

  const sseText = await sseRes.text();
  return parseGradioSseOutput(sseText);
}

function parseGradioSseOutput(sseText) {
  const blocks = sseText.split(/\r?\n\r?\n/);
  let lastData = null;

  for (const block of blocks) {
    if (!block.trim()) continue;
    const lines = block.split(/\r?\n/);
    let eventType = '';
    const dataLines = [];

    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventType = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }

    const rawData = dataLines.join('\n');
    if (eventType === 'error') {
      let errMsg = rawData;
      try {
        const parsedErr = JSON.parse(rawData);
        errMsg = parsedErr?.message || parsedErr?.title || rawData;
      } catch {
        // keep raw string
      }
      throw new Error(errMsg || 'Gradio Space returned an error');
    }

    if (eventType === 'complete' && rawData) {
      return JSON.parse(rawData);
    }

    if (rawData && rawData !== 'null') {
      try {
        lastData = JSON.parse(rawData);
      } catch {
        // ignore partial non-JSON lines
      }
    }
  }

  if (lastData !== null) return lastData;
  throw new Error('Empty response from Space');
}
