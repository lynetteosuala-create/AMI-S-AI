const WORKSPACE_STORAGE_KEY = 'amis_ai_workspace_id';
const SESSION_TOKEN_KEY = 'amis_ai_session_token';

let memoryWorkspaceId = '';
let memorySessionToken = '';

export function getWorkspaceId(): string {
  if (memoryWorkspaceId && /^[a-zA-Z0-9_-]{12,64}$/.test(memoryWorkspaceId)) {
    return memoryWorkspaceId;
  }
  try {
    let id =
      window.localStorage.getItem(WORKSPACE_STORAGE_KEY) ||
      window.sessionStorage.getItem(WORKSPACE_STORAGE_KEY) ||
      '';
    if (!/^[a-zA-Z0-9_-]{12,64}$/.test(id)) {
      const bytes = new Uint8Array(16);
      window.crypto.getRandomValues(bytes);
      id =
        'ws_' +
        Array.from(bytes)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
    }
    memoryWorkspaceId = id;
    try {
      window.localStorage.setItem(WORKSPACE_STORAGE_KEY, id);
    } catch {
      // Ignore storage quota / iframe restrictions
    }
    try {
      window.sessionStorage.setItem(WORKSPACE_STORAGE_KEY, id);
    } catch {
      // Ignore storage quota / iframe restrictions
    }
    return id;
  } catch {
    memoryWorkspaceId = memoryWorkspaceId || `ws_${Date.now()}_fallback`;
    return memoryWorkspaceId;
  }
}

export function getSessionToken(): string {
  if (memorySessionToken) return memorySessionToken;
  try {
    const stored =
      window.localStorage.getItem(SESSION_TOKEN_KEY) ||
      window.sessionStorage.getItem(SESSION_TOKEN_KEY) ||
      '';
    memorySessionToken = stored;
    return stored;
  } catch {
    return '';
  }
}

export function setSessionToken(token: string | null): void {
  memorySessionToken = token || '';
  try {
    if (token) {
      window.localStorage.setItem(SESSION_TOKEN_KEY, token);
      window.sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(SESSION_TOKEN_KEY);
      window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
    }
  } catch {
    // Ignore storage restrictions
  }
}

function cleanHttpErrorMessage(rawText: string, status: number): string {
  const trimmed = rawText.trim();
  if (!trimmed) return `Request failed (${status}).`;
  if (trimmed.startsWith('<')) {
    const titleMatch = trimmed.match(/<title[^>]*>([^<]+)<\/title>/i);
    const label = titleMatch?.[1]?.trim() || `HTTP ${status}`;
    if (label.toUpperCase().includes('NOT_FOUND') || status === 404) {
      return 'Backend API endpoint was not found (404). Please verify the server/API deployment.';
    }
    if (label.toLowerCase().includes('starting server')) {
      return 'The backend server is still starting up. Please wait a moment and try again.';
    }
    return `Backend returned HTML (${label}) instead of JSON. Please verify the API route deployment.`;
  }
  return trimmed;
}

function isTransientHtmlBootResponse(rawText: string, contentType: string, status: number): boolean {
  const lowerBody = rawText.trim().toLowerCase();
  const lowerType = contentType.toLowerCase();
  const looksHtml = lowerType.includes('text/html') || lowerBody.startsWith('<!doctype') || lowerBody.startsWith('<html') || lowerBody.startsWith('<');
  if (!looksHtml) return false;
  if (lowerBody.includes('starting server')) return true;
  if (status === 502 || status === 503 || status === 504) return true;
  return false;
}

function sleepWithAbort(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function waitForBackendReady(signal?: AbortSignal | null, maxWaitMs = 10000): Promise<boolean> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    if (signal?.aborted) return false;
    try {
      const res = await fetch('/api/health', {
        method: 'GET',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          'Cache-Control': 'no-store',
        },
        credentials: 'include',
        signal: signal || undefined,
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && ct.includes('application/json')) {
        const data = (await res.json()) as { ok?: boolean };
        if (data?.ok) return true;
      }
    } catch {
      if (signal?.aborted) return false;
    }
    await sleepWithAbort(900, signal).catch(() => {});
  }
  return false;
}

export function buildApiHeaders(extra?: HeadersInit, hasJsonBody?: boolean): Headers {
  const headers = new Headers(extra || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');
  headers.set('X-AMI-Workspace', getWorkspaceId());
  const sessionToken = getSessionToken();
  if (sessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${sessionToken}`);
  }
  if (hasJsonBody && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return headers;
}

export async function apiJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const maxAttempts = 5;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const headers = buildApiHeaders(options.headers, Boolean(options.body && !isFormData));
    const res = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
    });
    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();

    if (isTransientHtmlBootResponse(text, contentType, res.status) && attempt < maxAttempts - 1) {
      await waitForBackendReady(options.signal, 3500);
      await sleepWithAbort(400 + attempt * 350, options.signal);
      continue;
    }

    let data: Record<string, unknown> | null = null;
    let parseErrorMessage = '';
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parseErrorMessage = cleanHttpErrorMessage(text, res.status);
    }

    if (!res.ok) {
      throw new Error(
        (data && typeof data.error === 'string' && data.error) ||
          parseErrorMessage ||
          `Request failed with status ${res.status}`
      );
    }
    if (data === null) {
      throw new Error(parseErrorMessage || 'Received an invalid non-JSON response from the server.');
    }
    return data as T;
  }

  throw new Error('The backend server is still starting up. Please try again in a moment.');
}

export async function streamSse(
  url: string,
  body: Record<string, unknown>,
  callbacks: {
    onEvent: (event: Record<string, unknown>) => void;
    signal?: AbortSignal;
  }
): Promise<void> {
  const maxAttempts = 4;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const headers = buildApiHeaders(undefined, true);
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(body),
      signal: callbacks.signal,
    });

    const contentType = (res.headers.get('content-type') || '').toLowerCase();

    if (!res.ok) {
      const errText = await res.text();
      if (isTransientHtmlBootResponse(errText, contentType, res.status) && attempt < maxAttempts - 1) {
        await waitForBackendReady(callbacks.signal, 4000);
        await sleepWithAbort(450 + attempt * 400, callbacks.signal);
        continue;
      }
      let msg = `Request failed (${res.status})`;
      try {
        const parsed = JSON.parse(errText) as { error?: string };
        if (parsed.error) msg = parsed.error;
      } catch {
        if (errText) msg = cleanHttpErrorMessage(errText, res.status);
      }
      throw new Error(msg);
    }

    if (contentType.includes('text/html')) {
      const htmlText = await res.text();
      if (isTransientHtmlBootResponse(htmlText, contentType, res.status) && attempt < maxAttempts - 1) {
        await waitForBackendReady(callbacks.signal, 4000);
        await sleepWithAbort(450 + attempt * 400, callbacks.signal);
        continue;
      }
      throw new Error(cleanHttpErrorMessage(htmlText, res.status));
    }

    const reader = res.body?.getReader();
    if (!reader) throw new Error('Streaming is not supported in this browser.');

    const decoder = new TextDecoder();
    let buffer = '';
    let receivedAnyEvent = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunkText = decoder.decode(value, { stream: true });
      buffer += chunkText;

      if (!receivedAnyEvent && buffer.trimStart().startsWith('<')) {
        // Proxy sent HTML without text/html content-type header
        if (isTransientHtmlBootResponse(buffer, 'text/html', res.status) && attempt < maxAttempts - 1) {
          await reader.cancel().catch(() => {});
          await waitForBackendReady(callbacks.signal, 4000);
          await sleepWithAbort(450 + attempt * 400, callbacks.signal);
          buffer = '';
          break;
        }
        throw new Error(cleanHttpErrorMessage(buffer, res.status));
      }

      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const jsonStr = trimmed.slice(5).trim();
        if (!jsonStr) continue;
        try {
          const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
          receivedAnyEvent = true;
          callbacks.onEvent(parsed);
        } catch {
          // Ignore partial line parse errors
        }
      }
    }

    if (receivedAnyEvent || callbacks.signal?.aborted) {
      return;
    }
    if (attempt < maxAttempts - 1) {
      await waitForBackendReady(callbacks.signal, 3500);
      continue;
    }
    throw new Error("No response was received from AMI'S AI. Please try again.");
  }
}
