import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

let cachedSessionSecret: string | null = null;

function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  if (cachedSessionSecret) return cachedSessionSecret;

  try {
    const row = db.prepare("SELECT value FROM platform_config WHERE key = 'session_secret'").get() as
      | { value: string }
      | undefined;
    if (row?.value && row.value.length >= 32) {
      cachedSessionSecret = row.value;
      return cachedSessionSecret;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    db.prepare(`
      INSERT INTO platform_config (key, value) VALUES ('session_secret', ?)
      ON CONFLICT(key) DO NOTHING
    `).run(generated);
    const saved = db.prepare("SELECT value FROM platform_config WHERE key = 'session_secret'").get() as
      | { value: string }
      | undefined;
    cachedSessionSecret = saved?.value || generated;
    return cachedSessionSecret;
  } catch {
    cachedSessionSecret = crypto.randomBytes(32).toString('hex');
    return cachedSessionSecret;
  }
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
  plan_id: string;
  status: string;
  daily_message_count: number;
  total_messages: number;
  total_tokens_estimate: number;
  last_usage_date: string;
  created_at: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser | null;
      ownerKey?: string;
      workspaceKey?: string;
      sessionToken?: string;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function hashToken(token: string): string {
  return crypto.createHmac('sha256', getSessionSecret()).update(token).digest('hex');
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

export function isHttpsRequest(req: Request): boolean {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

export function setCookieHeader(
  res: Response,
  req: Request,
  name: string,
  value: string,
  maxAgeSeconds: number,
  httpOnly = true
) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (httpOnly) parts.push('HttpOnly');
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearCookieHeader(res: Response, req: Request, name: string) {
  const secure = isHttpsRequest(req);
  const parts = [`${name}=`, 'Path=/', 'Max-Age=0', 'HttpOnly'];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function createSessionForUser(userId: string): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 14).toISOString();
  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(crypto.randomUUID(), userId, tokenHash, expiresAt, new Date().toISOString());
  return { token, expiresAt };
}

export function verifySameOriginForCookieMutation(req: Request, res: Response, next: NextFunction) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return next();
  }
  // Custom AJAX header cannot be forged by cross-site HTML forms
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return next();
  }
  const origin = req.headers.origin;
  const rawForwardedHost = (req.headers['x-forwarded-host'] as string) || '';
  const candidateHosts = new Set<string>();
  for (const part of [...rawForwardedHost.split(','), req.headers.host || '']) {
    const trimmed = part.trim().toLowerCase();
    if (trimmed) candidateHosts.add(trimmed);
  }
  if (process.env.APP_URL) {
    try {
      candidateHosts.add(new URL(process.env.APP_URL).host.toLowerCase());
    } catch {
      // Ignore malformed APP_URL
    }
  }
  if (origin && candidateHosts.size > 0) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (!candidateHosts.has(originHost)) {
        return res.status(403).json({ error: 'Cross-origin request blocked.' });
      }
    } catch {
      return res.status(403).json({ error: 'Invalid request origin.' });
    }
  }
  next();
}

export function attachAuthContext(req: Request, res: Response, next: NextFunction) {
  const cookies = parseCookies(req.headers.cookie);
  let rawToken = '';
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    rawToken = authHeader.slice(7).trim();
  } else if (cookies.ami_session) {
    rawToken = cookies.ami_session;
  }

  let user: AuthUser | null = null;
  if (rawToken) {
    try {
      const tokenHash = hashToken(rawToken);
      const row = db
        .prepare(
          `SELECT u.id, u.email, u.name, u.role, u.plan_id, u.status, u.daily_message_count,
                  u.total_messages, u.total_tokens_estimate, u.last_usage_date, u.created_at, s.expires_at
           FROM sessions s
           JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = ?`
        )
        .get(tokenHash) as (AuthUser & { expires_at: string }) | undefined;

      if (row && new Date(row.expires_at).getTime() > Date.now() && row.status === 'active') {
        const { expires_at: _exp, ...safeUser } = row;
        user = safeUser;
        req.sessionToken = rawToken;
      }
    } catch (err) {
      console.error('[AMI auth context error]:', err);
    }
  }

  const headerWorkspace = (req.headers['x-ami-workspace'] as string) || '';
  const cookieWorkspace = cookies.ami_workspace_id || '';
  const isValidWorkspace = (val: string) => /^[a-zA-Z0-9_-]{12,64}$/.test(val);

  let workspaceKey = '';
  if (isValidWorkspace(headerWorkspace)) {
    workspaceKey = headerWorkspace;
    if (cookieWorkspace !== headerWorkspace) {
      setCookieHeader(res, req, 'ami_workspace_id', workspaceKey, 60 * 60 * 24 * 90, true);
    }
  } else if (isValidWorkspace(cookieWorkspace)) {
    workspaceKey = cookieWorkspace;
  } else {
    workspaceKey = `ws_${crypto.randomUUID().replace(/-/g, '')}`;
    setCookieHeader(res, req, 'ami_workspace_id', workspaceKey, 60 * 60 * 24 * 90, true);
  }

  req.user = user;
  req.workspaceKey = workspaceKey;
  req.ownerKey = user ? `user:${user.id}` : workspaceKey;
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'Please sign in to access this feature.' });
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator privileges are required.' });
  }
  next();
}

export function hasAnyAdminAccount(): boolean {
  const row = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get() as { count: number };
  return row.count > 0;
}

export function isAdminPasscodeConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
}

export function verifyEnvAdminPasscode(candidate: string): boolean {
  const configured = process.env.ADMIN_PASSCODE?.trim();
  if (!configured) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(configured);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
