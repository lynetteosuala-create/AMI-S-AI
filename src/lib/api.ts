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
    return `Backend returned HTML (${label}) instead of JSON. Please verify the API route deployment.`;
  }
  return trimmed;
}

export async function apiJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');
  headers.set('X-AMI-Workspace', getWorkspaceId());
  const sessionToken = getSessionToken();
  if (sessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${sessionToken}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });
  const text = await res.text();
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

export async function streamSse(
  url: string,
  body: Record<string, unknown>,
  callbacks: {
    onEvent: (event: Record<string, unknown>) => void;
    signal?: AbortSignal;
  }
): Promise<void> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    'X-AMI-Workspace': getWorkspaceId(),
  };
  const sessionToken = getSessionToken();
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }

  const res = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify(body),
    signal: callbacks.signal,
  });

  if (!res.ok) {
    const errText = await res.text();
    let msg = `Request failed (${res.status})`;
    try {
      const parsed = JSON.parse(errText) as { error?: string };
      if (parsed.error) msg = parsed.error;
    } catch {
      if (errText) msg = cleanHttpErrorMessage(errText, res.status);
    }
    throw new Error(msg);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    throw new Error('The AI chat endpoint returned an HTML page instead of an event stream. Check API deployment.');
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error('Streaming is not supported in this browser.');

  const decoder = new TextDecoder();
  let buffer = '';
  let receivedAnyEvent = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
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

  if (!receivedAnyEvent && !callbacks.signal?.aborted) {
    throw new Error('No response was received from AMI\'S AI. Please try again.');
  }
}
