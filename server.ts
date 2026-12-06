import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import {
  attachAuthContext,
  clearCookieHeader,
  createSessionForUser,
  hasAnyAdminAccount,
  hashPassword,
  hashToken,
  isAdminPasscodeConfigured,
  requireAdmin,
  requireAuth,
  setCookieHeader,
  verifyEnvAdminPasscode,
  verifyPassword,
  verifySameOriginForCookieMutation,
} from './server/auth.ts';
import {
  UPLOAD_DIR,
  db,
  getPlatformConfig,
  initDatabase,
  logPlatformError,
  setPlatformConfigValue,
} from './server/db.ts';
import {
  detectChatVisualIntent,
  generateOrEditImage,
  generateSpeechWav,
  isGeminiConfigured,
  streamConversationResponse,
  streamToolResponse,
  transcribeAudioBuffer,
} from './server/gemini.ts';

import type { NextFunction } from 'express';

dotenv.config();
initDatabase();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

// Health endpoint available immediately even before auth context or Vite readiness
app.get('/api/health', (_req, res) => {
  let dbReady = false;
  try {
    db.prepare('SELECT 1').get();
    dbReady = true;
  } catch {
    dbReady = false;
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    status: 'ready',
    dbReady,
    aiConfigured: isGeminiConfigured(),
    timestamp: new Date().toISOString(),
  });
});

app.use('/api', (_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

app.use(verifySameOriginForCookieMutation);
app.use(attachAuthContext);

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

const ALLOWED_UPLOAD_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'text/javascript',
  'application/javascript',
  'text/typescript',
  'text/html',
  'text/css',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/ogg',
]);

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const uploadMiddleware = multer({
  storage: uploadStorage,
  limits: {
    fileSize: 25 * 1024 * 1024, // Hard ceiling; per-plan limit checked inside handler
  },
});

const memoryAudioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function getOrInitSettings(ownerKey: string) {
  let row = db.prepare('SELECT * FROM user_settings WHERE owner_key = ?').get(ownerKey) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO user_settings (
        owner_key, theme, default_personality_id, custom_personality_prompt,
        voice_name, voice_speed, voice_volume, auto_speak_voice, language,
        stream_responses, enter_to_send, save_history, notifications_enabled,
        sound_enabled, sound_volume, updated_at
      ) VALUES (?, 'light', 'savage', '', 'Kore', 1.0, 1.0, 1, 'en', 1, 1, 1, 1, 1, 0.45, ?)
    `).run(ownerKey, now);
    row = db.prepare('SELECT * FROM user_settings WHERE owner_key = ?').get(ownerKey) as Record<string, unknown>;
  }
  return {
    theme: (row.theme as string) || 'light',
    defaultPersonalityId: (row.default_personality_id as string) || 'savage',
    customPersonalityPrompt: (row.custom_personality_prompt as string) || '',
    voiceName: (row.voice_name as string) || 'Kore',
    voiceSpeed: Number(row.voice_speed ?? 1.0),
    voiceVolume: Number(row.voice_volume ?? 1.0),
    autoSpeakVoice: Boolean(row.auto_speak_voice),
    language: (row.language as string) || 'en',
    streamResponses: Boolean(row.stream_responses),
    enterToSend: Boolean(row.enter_to_send),
    saveHistory: Boolean(row.save_history),
    notificationsEnabled: Boolean(row.notifications_enabled),
    soundEnabled: row.sound_enabled === undefined ? true : Boolean(row.sound_enabled),
    soundVolume: typeof row.sound_volume === 'number' ? Number(row.sound_volume) : 0.45,
  };
}

function getUsageInfo(req: Request) {
  const today = todayIsoDate();
  const cfg = getPlatformConfig();
  if (req.user) {
    const plan = db.prepare('SELECT * FROM pricing_plans WHERE id = ?').get(req.user.plan_id) as
      | { id: string; name: string; daily_message_limit: number; max_file_size_mb: number }
      | undefined;
    const limit = plan?.daily_message_limit ?? 100;
    const used = req.user.last_usage_date === today ? req.user.daily_message_count : 0;
    return {
      planId: plan?.id || 'free',
      planName: plan?.name || 'Starter',
      usedToday: used,
      dailyLimit: limit,
      maxFileSizeMb: plan?.max_file_size_mb ?? Number(cfg.max_upload_mb || 10),
      totalMessages: req.user.total_messages,
      totalTokensEstimate: req.user.total_tokens_estimate,
    };
  }
  const ownerKey = req.ownerKey || 'guest';
  const row = db.prepare('SELECT daily_message_count, last_usage_date FROM guest_usage WHERE owner_key = ?').get(
    ownerKey
  ) as { daily_message_count: number; last_usage_date: string } | undefined;
  const limit = Number(cfg.guest_daily_limit || 50);
  const used = row && row.last_usage_date === today ? row.daily_message_count : 0;
  return {
    planId: 'guest',
    planName: 'Guest Explorer',
    usedToday: used,
    dailyLimit: limit,
    maxFileSizeMb: Number(cfg.max_upload_mb || 10),
    totalMessages: used,
    totalTokensEstimate: 0,
  };
}

function incrementUsage(req: Request, tokenEstimate: number) {
  const today = todayIsoDate();
  if (req.user) {
    const current = req.user.last_usage_date === today ? req.user.daily_message_count : 0;
    db.prepare(`
      UPDATE users
      SET daily_message_count = ?, total_messages = total_messages + 1,
          total_tokens_estimate = total_tokens_estimate + ?, last_usage_date = ?
      WHERE id = ?
    `).run(current + 1, tokenEstimate, today, req.user.id);
    req.user.daily_message_count = current + 1;
    req.user.last_usage_date = today;
  } else if (req.ownerKey) {
    const row = db.prepare('SELECT daily_message_count, last_usage_date FROM guest_usage WHERE owner_key = ?').get(
      req.ownerKey
    ) as { daily_message_count: number; last_usage_date: string } | undefined;
    const current = row && row.last_usage_date === today ? row.daily_message_count : 0;
    db.prepare(`
      INSERT INTO guest_usage (owner_key, daily_message_count, last_usage_date)
      VALUES (?, ?, ?)
      ON CONFLICT(owner_key) DO UPDATE SET daily_message_count = excluded.daily_message_count, last_usage_date = excluded.last_usage_date
    `).run(req.ownerKey, current + 1, today);
  }
}

function containsDisallowedUrl(text: string): boolean {
  return /(?:https?:\/\/|ftp:\/\/|www\.)\S+/i.test(text);
}

// ---------- PUBLIC STATUS & DISCOVERY ROUTES ----------

app.get('/api/status', (_req, res) => {
  const cfg = getPlatformConfig();
  res.json({
    aiConfigured: isGeminiConfigured(),
    siteName: cfg.site_name || "AMI'S AI",
    welcomeMessage: cfg.welcome_message || "Hello! Welcome to Ami's AI. What would you like to explore today?",
    defaultModel: cfg.default_model || 'gemini-4-hydrogen',
    hasAdmin: hasAnyAdminAccount(),
    adminPasscodeConfigured: isAdminPasscodeConfigured(),
    allowRegistration: cfg.allow_registration !== 'false',
    maintenanceMode: cfg.maintenance_mode === 'true',
    paymentGatewayConfigured: cfg.payment_gateway_configured === 'true',
    paymentNotice: cfg.payment_notice || '',
  });
});

app.get('/api/personalities', (_req, res) => {
  const rows = db
    .prepare('SELECT id, name, tagline, description, voice_style_hint, is_enabled, sort_order FROM personalities WHERE is_enabled = 1 ORDER BY sort_order ASC')
    .all();
  res.json({ personalities: rows });
});

app.get('/api/tools', (_req, res) => {
  const rows = db
    .prepare('SELECT id, name, description, category, input_placeholder, is_enabled, usage_count, sort_order FROM tools_config WHERE is_enabled = 1 ORDER BY sort_order ASC')
    .all();
  res.json({ tools: rows });
});

app.get('/api/plans', (_req, res) => {
  const cfg = getPlatformConfig();
  const rows = db.prepare('SELECT * FROM pricing_plans WHERE is_active = 1 ORDER BY price_amount ASC').all() as Array<
    Record<string, unknown>
  >;
  const plans = rows.map((r) => ({
    ...r,
    features: JSON.parse((r.features_json as string) || '[]'),
    is_purchasable: Boolean(r.is_purchasable),
  }));
  res.json({
    plans,
    paymentGatewayConfigured: cfg.payment_gateway_configured === 'true',
    paymentCurrency: cfg.payment_currency || '',
    paymentPurpose: cfg.payment_purpose || '',
    paymentNotice: cfg.payment_notice || '',
  });
});

// ---------- AUTH & ACCOUNT SECURITY ROUTES ----------

app.get('/api/auth/me', (req, res) => {
  const ownerKey = req.ownerKey || 'guest';
  res.json({
    user: req.user,
    usage: getUsageInfo(req),
    settings: getOrInitSettings(ownerKey),
    hasAdmin: hasAnyAdminAccount(),
    adminPasscodeConfigured: isAdminPasscodeConfigured(),
  });
});

app.post('/api/auth/register', (req, res) => {
  const cfg = getPlatformConfig();
  if (cfg.allow_registration === 'false') {
    return res.status(403).json({ error: 'New account registrations are currently paused by the administrator.' });
  }
  const { name, email, password } = req.body || {};
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const rawPassword = String(password || '');

  if (cleanName.length < 2 || cleanName.length > 80) {
    return res.status(400).json({ error: 'Name must be between 2 and 80 characters.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (rawPassword.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const userId = crypto.randomUUID();
  const now = new Date().toISOString();
  const passwordHash = hashPassword(rawPassword);

  db.prepare(`
    INSERT INTO users (id, email, name, password_hash, role, plan_id, status, daily_message_count, total_messages, total_tokens_estimate, last_usage_date, created_at)
    VALUES (?, ?, ?, ?, 'user', 'free', 'active', 0, 0, 0, ?, ?)
  `).run(userId, cleanEmail, cleanName, passwordHash, todayIsoDate(), now);

  // Migrate current guest workspace conversations & settings to the newly registered user
  const guestOwnerKey = req.ownerKey;
  const userOwnerKey = `user:${userId}`;
  if (guestOwnerKey && !guestOwnerKey.startsWith('user:')) {
    db.prepare('UPDATE conversations SET owner_key = ?, user_id = ? WHERE owner_key = ?').run(
      userOwnerKey,
      userId,
      guestOwnerKey
    );
    db.prepare('UPDATE uploads SET owner_key = ?, user_id = ? WHERE owner_key = ?').run(
      userOwnerKey,
      userId,
      guestOwnerKey
    );
    db.prepare('UPDATE OR IGNORE user_settings SET owner_key = ? WHERE owner_key = ?').run(
      userOwnerKey,
      guestOwnerKey
    );
  }

  const { token } = createSessionForUser(userId);
  setCookieHeader(res, req, 'ami_session', token, 60 * 60 * 24 * 14, true);

  const user = db
    .prepare('SELECT id, email, name, role, plan_id, status, daily_message_count, total_messages, total_tokens_estimate, last_usage_date, created_at FROM users WHERE id = ?')
    .get(userId);

  res.status(201).json({ user, token });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const rawPassword = String(password || '');

  if (!cleanEmail || !rawPassword) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail) as
    | (Record<string, unknown> & { id: string; password_hash: string; status: string })
    | undefined;

  if (!userRow || !verifyPassword(rawPassword, userRow.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  if (userRow.status !== 'active') {
    return res.status(403).json({ error: 'This account is suspended. Please contact the administrator.' });
  }

  // Claim any unclaimed guest workspace conversations & uploads from this browser
  const guestOwnerKey = req.ownerKey;
  const userOwnerKey = `user:${userRow.id}`;
  if (guestOwnerKey && !guestOwnerKey.startsWith('user:')) {
    db.prepare('UPDATE conversations SET owner_key = ?, user_id = ? WHERE owner_key = ? AND user_id IS NULL').run(
      userOwnerKey,
      userRow.id,
      guestOwnerKey
    );
    db.prepare('UPDATE uploads SET owner_key = ?, user_id = ? WHERE owner_key = ? AND user_id IS NULL').run(
      userOwnerKey,
      userRow.id,
      guestOwnerKey
    );
  }

  const { token } = createSessionForUser(userRow.id);
  setCookieHeader(res, req, 'ami_session', token, 60 * 60 * 24 * 14, true);

  const { password_hash: _ph, ...safeUser } = userRow;
  res.json({ user: safeUser, token });
});

app.post('/api/auth/logout', (req, res) => {
  if (req.sessionToken) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(req.sessionToken));
  }
  clearCookieHeader(res, req, 'ami_session');
  res.json({ ok: true });
});

app.patch('/api/auth/profile', requireAuth, (req, res) => {
  const cleanName = String(req.body?.name || '').trim();
  if (cleanName.length < 2 || cleanName.length > 80) {
    return res.status(400).json({ error: 'Name must be between 2 and 80 characters.' });
  }
  db.prepare('UPDATE users SET name = ? WHERE id = ?').run(cleanName, req.user!.id);
  const updated = db
    .prepare('SELECT id, email, name, role, plan_id, status, daily_message_count, total_messages, total_tokens_estimate, last_usage_date, created_at FROM users WHERE id = ?')
    .get(req.user!.id);
  res.json({ user: updated });
});

app.post('/api/auth/password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword || String(newPassword).length < 8) {
    return res.status(400).json({ error: 'Provide current password and a new password of at least 8 characters.' });
  }
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as { password_hash: string };
  if (!verifyPassword(String(currentPassword), row.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(newPassword)), req.user!.id);
  res.json({ ok: true });
});

app.delete('/api/auth/account', requireAuth, (req, res) => {
  const password = String(req.body?.password || '');
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as { password_hash: string };
  if (!verifyPassword(password, row.password_hash)) {
    return res.status(401).json({ error: 'Password verification failed. Account was not deleted.' });
  }

  const userId = req.user!.id;
  const ownerKey = `user:${userId}`;

  // Remove uploaded files from disk
  const uploads = db.prepare('SELECT storage_filename FROM uploads WHERE owner_key = ?').all(ownerKey) as Array<{
    storage_filename: string;
  }>;
  for (const u of uploads) {
    const resolved = path.resolve(UPLOAD_DIR, u.storage_filename);
    if (resolved.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  }

  db.prepare('DELETE FROM uploads WHERE owner_key = ?').run(ownerKey);
  db.prepare('DELETE FROM conversations WHERE owner_key = ?').run(ownerKey);
  db.prepare('DELETE FROM user_settings WHERE owner_key = ?').run(ownerKey);
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  clearCookieHeader(res, req, 'ami_session');
  res.json({ ok: true });
});

// One-time admin claim or ADMIN_PASSCODE login/elevation
app.post('/api/auth/claim-admin', (req, res) => {
  const { passcode, name, email, password } = req.body || {};
  const adminExists = hasAnyAdminAccount();
  const envPasscodeConfigured = isAdminPasscodeConfigured();

  // Case 1: ADMIN_PASSCODE is configured in server environment
  if (envPasscodeConfigured) {
    if (!passcode || !verifyEnvAdminPasscode(String(passcode))) {
      return res.status(403).json({ error: 'Invalid administrator passcode.' });
    }
    if (req.user) {
      db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(req.user.id);
      const updated = db
        .prepare('SELECT id, email, name, role, plan_id, status, daily_message_count, total_messages, total_tokens_estimate, last_usage_date, created_at FROM users WHERE id = ?')
        .get(req.user.id);
      return res.json({ user: updated });
    }
  } else if (adminExists) {
    return res.status(403).json({
      error: 'An administrator account already exists. Please sign in with the administrator email and password.',
    });
  }

  // Case 2: First-run admin claim when no admin exists yet (or passcode verified for new admin account)
  if (req.user && !adminExists) {
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(req.user.id);
    const updated = db
      .prepare('SELECT id, email, name, role, plan_id, status, daily_message_count, total_messages, total_tokens_estimate, last_usage_date, created_at FROM users WHERE id = ?')
      .get(req.user.id);
    return res.json({ user: updated });
  }

  const cleanName = String(name || 'Platform Owner').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const rawPassword = String(password || '');

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || rawPassword.length < 8) {
    return res.status(400).json({ error: 'Enter a valid email and a password of at least 8 characters.' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail) as { id: string } | undefined;
  if (existing) {
    return res.status(409).json({ error: 'Account already exists. Sign in first, or use a different email.' });
  }

  const userId = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (id, email, name, password_hash, role, plan_id, status, daily_message_count, total_messages, total_tokens_estimate, last_usage_date, created_at)
    VALUES (?, ?, ?, ?, 'admin', 'free', 'active', 0, 0, 0, ?, ?)
  `).run(userId, cleanEmail, cleanName, hashPassword(rawPassword), todayIsoDate(), now);

  const { token } = createSessionForUser(userId);
  setCookieHeader(res, req, 'ami_session', token, 60 * 60 * 24 * 14, true);

  const user = db
    .prepare('SELECT id, email, name, role, plan_id, status, daily_message_count, total_messages, total_tokens_estimate, last_usage_date, created_at FROM users WHERE id = ?')
    .get(userId);
  res.status(201).json({ user, token });
});

// ---------- SETTINGS & DATA MANAGEMENT ROUTES ----------

app.get('/api/settings', (req, res) => {
  res.json({ settings: getOrInitSettings(req.ownerKey || 'guest') });
});

app.put('/api/settings', (req, res) => {
  const ownerKey = req.ownerKey || 'guest';
  const current = getOrInitSettings(ownerKey);
  const b = req.body || {};

  const next = {
    theme: b.theme === 'dark' ? 'dark' : b.theme === 'light' ? 'light' : current.theme,
    defaultPersonalityId: typeof b.defaultPersonalityId === 'string' ? b.defaultPersonalityId : current.defaultPersonalityId,
    customPersonalityPrompt:
      typeof b.customPersonalityPrompt === 'string'
        ? b.customPersonalityPrompt.slice(0, 2000)
        : current.customPersonalityPrompt,
    voiceName: ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'].includes(b.voiceName)
      ? b.voiceName
      : current.voiceName,
    voiceSpeed:
      typeof b.voiceSpeed === 'number' ? Math.min(1.75, Math.max(0.6, b.voiceSpeed)) : current.voiceSpeed,
    voiceVolume:
      typeof b.voiceVolume === 'number' ? Math.min(1.0, Math.max(0.0, b.voiceVolume)) : current.voiceVolume,
    autoSpeakVoice: typeof b.autoSpeakVoice === 'boolean' ? b.autoSpeakVoice : current.autoSpeakVoice,
    language: typeof b.language === 'string' ? b.language.slice(0, 10) : current.language,
    streamResponses: typeof b.streamResponses === 'boolean' ? b.streamResponses : current.streamResponses,
    enterToSend: typeof b.enterToSend === 'boolean' ? b.enterToSend : current.enterToSend,
    saveHistory: typeof b.saveHistory === 'boolean' ? b.saveHistory : current.saveHistory,
    notificationsEnabled:
      typeof b.notificationsEnabled === 'boolean' ? b.notificationsEnabled : current.notificationsEnabled,
    soundEnabled: typeof b.soundEnabled === 'boolean' ? b.soundEnabled : current.soundEnabled,
    soundVolume:
      typeof b.soundVolume === 'number' ? Math.min(1.0, Math.max(0.0, b.soundVolume)) : current.soundVolume,
  };

  db.prepare(`
    INSERT INTO user_settings (
      owner_key, theme, default_personality_id, custom_personality_prompt,
      voice_name, voice_speed, voice_volume, auto_speak_voice, language,
      stream_responses, enter_to_send, save_history, notifications_enabled,
      sound_enabled, sound_volume, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(owner_key) DO UPDATE SET
      theme = excluded.theme,
      default_personality_id = excluded.default_personality_id,
      custom_personality_prompt = excluded.custom_personality_prompt,
      voice_name = excluded.voice_name,
      voice_speed = excluded.voice_speed,
      voice_volume = excluded.voice_volume,
      auto_speak_voice = excluded.auto_speak_voice,
      language = excluded.language,
      stream_responses = excluded.stream_responses,
      enter_to_send = excluded.enter_to_send,
      save_history = excluded.save_history,
      notifications_enabled = excluded.notifications_enabled,
      sound_enabled = excluded.sound_enabled,
      sound_volume = excluded.sound_volume,
      updated_at = excluded.updated_at
  `).run(
    ownerKey,
    next.theme,
    next.defaultPersonalityId,
    next.customPersonalityPrompt,
    next.voiceName,
    next.voiceSpeed,
    next.voiceVolume,
    next.autoSpeakVoice ? 1 : 0,
    next.language,
    next.streamResponses ? 1 : 0,
    next.enterToSend ? 1 : 0,
    next.saveHistory ? 1 : 0,
    next.notificationsEnabled ? 1 : 0,
    next.soundEnabled ? 1 : 0,
    next.soundVolume,
    new Date().toISOString()
  );

  res.json({ settings: next });
});

app.delete('/api/settings/history', (req, res) => {
  const ownerKey = req.ownerKey || 'guest';
  db.prepare('DELETE FROM conversations WHERE owner_key = ?').run(ownerKey);
  res.json({ ok: true });
});

app.get('/api/settings/export', (req, res) => {
  const ownerKey = req.ownerKey || 'guest';
  const conversations = db
    .prepare('SELECT * FROM conversations WHERE owner_key = ? ORDER BY updated_at DESC')
    .all(ownerKey) as Array<{ id: string }>;
  const exported = conversations.map((c) => {
    const messages = db
      .prepare('SELECT role, content, personality_id, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
      .all(c.id);
    return { ...c, messages };
  });
  res.json({ exportedAt: new Date().toISOString(), conversations: exported });
});

// ---------- CONVERSATIONS & CHAT HISTORY ----------

function findAccessibleConversation(
  convId: string,
  req: Request
): { conv?: Record<string, unknown>; status?: number; error?: string } {
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId) as
    | Record<string, unknown>
    | undefined;
  if (!conv) {
    return {
      status: 404,
      error: 'This conversation could not be found. Start a New Chat to continue.',
    };
  }

  const ownerKey = req.ownerKey || 'guest';
  if (conv.owner_key === ownerKey) {
    return { conv };
  }

  if (req.user) {
    if (conv.user_id === req.user.id) {
      db.prepare('UPDATE conversations SET owner_key = ? WHERE id = ?').run(ownerKey, convId);
      return { conv: { ...conv, owner_key: ownerKey } };
    }
    if (req.workspaceKey && conv.owner_key === req.workspaceKey && !conv.user_id) {
      db.prepare('UPDATE conversations SET owner_key = ?, user_id = ? WHERE id = ?').run(
        ownerKey,
        req.user.id,
        convId
      );
      return { conv: { ...conv, owner_key: ownerKey, user_id: req.user.id } };
    }
  }

  return {
    status: 403,
    error: 'You do not have permission to access this conversation.',
  };
}

app.get('/api/conversations', (req, res) => {
  const ownerKey = req.ownerKey || 'guest';
  if (req.user && req.workspaceKey) {
    db.prepare('UPDATE conversations SET owner_key = ?, user_id = ? WHERE owner_key = ? AND user_id IS NULL').run(
      ownerKey,
      req.user.id,
      req.workspaceKey
    );
  }
  const q = String(req.query.q || '').trim().toLowerCase();
  const folder = String(req.query.folder || '').trim();

  let rows = (
    req.user
      ? db
          .prepare(
            `SELECT c.*,
              (SELECT content FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) as last_message,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) as message_count
             FROM conversations c
             WHERE c.owner_key = ? OR c.user_id = ?
             ORDER BY c.is_pinned DESC, c.updated_at DESC`
          )
          .all(ownerKey, req.user.id)
      : db
          .prepare(
            `SELECT c.*,
              (SELECT content FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) as last_message,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) as message_count
             FROM conversations c
             WHERE c.owner_key = ?
             ORDER BY c.is_pinned DESC, c.updated_at DESC`
          )
          .all(ownerKey)
  ) as Array<Record<string, unknown>>;

  if (folder && folder !== 'All') {
    rows = rows.filter((r) => r.folder === folder);
  }
  if (q) {
    rows = rows.filter((r) => {
      const titleMatch = String(r.title || '').toLowerCase().includes(q);
      const previewMatch = String(r.last_message || '').toLowerCase().includes(q);
      if (titleMatch || previewMatch) return true;
      const msgMatch = db
        .prepare('SELECT 1 FROM messages WHERE conversation_id = ? AND lower(content) LIKE ? LIMIT 1')
        .get(r.id as string, `%${q}%`);
      return Boolean(msgMatch);
    });
  }

  res.json({ conversations: rows });
});

app.post('/api/conversations', (req, res) => {
  const ownerKey = req.ownerKey || 'guest';
  const settings = getOrInitSettings(ownerKey);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const title = String(req.body?.title || 'New Conversation').trim().slice(0, 120) || 'New Conversation';
  const personalityId = String(req.body?.personalityId || settings.defaultPersonalityId || 'savage');
  const customPrompt = String(req.body?.customPersonalityPrompt ?? settings.customPersonalityPrompt ?? '');
  const folder = String(req.body?.folder || 'General').trim().slice(0, 40) || 'General';

  db.prepare(`
    INSERT INTO conversations (id, owner_key, user_id, title, personality_id, custom_personality_prompt, is_pinned, folder, is_shared, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?)
  `).run(id, ownerKey, req.user?.id || null, title, personalityId, customPrompt, folder, now, now);

  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
  res.status(201).json({ conversation: conv });
});

app.get('/api/conversations/:id', (req, res) => {
  const lookup = findAccessibleConversation(req.params.id, req);
  if (!lookup.conv) {
    return res.status(lookup.status || 404).json({ error: lookup.error || 'Conversation not found.' });
  }
  const messages = db
    .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
    .all(req.params.id) as Array<Record<string, unknown>>;

  res.json({
    conversation: lookup.conv,
    messages: messages.map((m) => ({
      ...m,
      attachments: JSON.parse((m.attachments_json as string) || '[]'),
      linkPreviews: JSON.parse((m.link_previews_json as string) || '[]'),
    })),
  });
});

app.patch('/api/conversations/:id', (req, res) => {
  const lookup = findAccessibleConversation(req.params.id, req);
  if (!lookup.conv) {
    return res.status(lookup.status || 404).json({ error: lookup.error || 'Conversation not found.' });
  }
  const conv = lookup.conv;

  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : (conv.title as string);
  const personalityId =
    typeof req.body?.personalityId === 'string' ? req.body.personalityId : (conv.personality_id as string);
  const customPrompt =
    typeof req.body?.customPersonalityPrompt === 'string'
      ? req.body.customPersonalityPrompt.slice(0, 2000)
      : (conv.custom_personality_prompt as string);
  const isPinned =
    typeof req.body?.isPinned === 'boolean' ? (req.body.isPinned ? 1 : 0) : (conv.is_pinned as number);
  const folder = typeof req.body?.folder === 'string' ? req.body.folder.trim().slice(0, 40) : (conv.folder as string);

  db.prepare(`
    UPDATE conversations
    SET title = ?, personality_id = ?, custom_personality_prompt = ?, is_pinned = ?, folder = ?, updated_at = ?
    WHERE id = ?
  `).run(title || 'Untitled Chat', personalityId, customPrompt, isPinned, folder || 'General', new Date().toISOString(), req.params.id);

  const updated = db.prepare('SELECT * FROM conversations WHERE id = ?').get(req.params.id);
  res.json({ conversation: updated });
});

app.delete('/api/conversations/:id', (req, res) => {
  const lookup = findAccessibleConversation(req.params.id, req);
  if (!lookup.conv) {
    return res.status(lookup.status || 404).json({ error: lookup.error || 'Conversation not found.' });
  }
  db.prepare('DELETE FROM conversations WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.post('/api/conversations/:id/share', (req, res) => {
  const lookup = findAccessibleConversation(req.params.id, req);
  if (!lookup.conv) {
    return res.status(lookup.status || 404).json({ error: lookup.error || 'Conversation not found.' });
  }
  const conv = lookup.conv as { id: string; share_token: string | null; is_shared: number };

  const enable = typeof req.body?.isShared === 'boolean' ? req.body.isShared : conv.is_shared === 0;
  const shareToken = conv.share_token || crypto.randomBytes(12).toString('hex');

  db.prepare('UPDATE conversations SET is_shared = ?, share_token = ? WHERE id = ?').run(
    enable ? 1 : 0,
    shareToken,
    conv.id
  );

  res.json({ isShared: enable, shareToken });
});

app.get('/api/share/:token', (req, res) => {
  const conv = db
    .prepare('SELECT id, title, personality_id, created_at, updated_at FROM conversations WHERE share_token = ? AND is_shared = 1')
    .get(req.params.token) as Record<string, unknown> | undefined;
  if (!conv) {
    return res.status(404).json({ error: 'Shared conversation not found or link is disabled.' });
  }
  const messages = db
    .prepare('SELECT id, role, content, attachments_json, link_previews_json, personality_id, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
    .all(conv.id as string) as Array<Record<string, unknown>>;

  res.json({
    conversation: conv,
    messages: messages.map((m) => {
      const parsedAtts = JSON.parse((m.attachments_json as string) || '[]') as Array<Record<string, unknown>>;
      return {
        ...m,
        attachments: parsedAtts.map((a) => ({
          ...a,
          url: typeof a.id === 'string' ? `/api/uploads/${a.id}?share=${encodeURIComponent(req.params.token)}` : a.url,
        })),
        linkPreviews: JSON.parse((m.link_previews_json as string) || '[]'),
      };
    }),
  });
});

// ---------- FILE UPLOAD & SERVING ----------

app.post('/api/uploads', uploadMiddleware.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded.' });
  }

  const cleanupFile = () => {
    const p = path.resolve(UPLOAD_DIR, req.file!.filename);
    if (p.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
  };

  const usage = getUsageInfo(req);
  const maxBytes = usage.maxFileSizeMb * 1024 * 1024;
  if (req.file.size > maxBytes) {
    cleanupFile();
    return res.status(413).json({ error: `File exceeds your plan limit of ${usage.maxFileSizeMb} MB.` });
  }

  const mime = req.file.mimetype || 'application/octet-stream';
  const ext = path.extname(req.file.originalname).toLowerCase();
  const textExts = new Set(['.txt', '.md', '.csv', '.json', '.js', '.ts', '.tsx', '.jsx', '.py', '.html', '.css', '.xml', '.yaml', '.yml']);
  const isTextLike = mime.startsWith('text/') || mime === 'application/json' || textExts.has(ext);

  if (!ALLOWED_UPLOAD_MIMES.has(mime) && !isTextLike) {
    cleanupFile();
    return res.status(400).json({ error: `Unsupported file type (${mime}). Upload images, PDFs, documents, audio, or text files.` });
  }

  let extractedText = '';
  let kind = 'file';
  if (mime.startsWith('image/')) kind = 'image';
  else if (mime === 'application/pdf') kind = 'pdf';
  else if (mime.startsWith('audio/')) kind = 'audio';
  else if (isTextLike) {
    kind = 'text';
    const filePath = path.resolve(UPLOAD_DIR, req.file.filename);
    if (filePath.startsWith(UPLOAD_DIR + path.sep)) {
      extractedText = fs.readFileSync(filePath, 'utf8').slice(0, 50000);
    }
  } else {
    kind = 'document';
    // Extract readable ASCII/UTF-8 text segments if legacy doc/docx fallback
    const filePath = path.resolve(UPLOAD_DIR, req.file.filename);
    if (filePath.startsWith(UPLOAD_DIR + path.sep)) {
      const raw = fs.readFileSync(filePath);
      const printable = raw.toString('utf8').replace(/[^\x20-\x7E\n\r\t]/g, ' ').replace(/\s{3,}/g, ' ').trim();
      extractedText = printable.slice(0, 20000);
    }
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const ownerKey = req.ownerKey || 'guest';

  db.prepare(`
    INSERT INTO uploads (id, owner_key, user_id, original_name, mime_type, size_bytes, storage_filename, extracted_text, kind, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    ownerKey,
    req.user?.id || null,
    req.file.originalname.slice(0, 180),
    isTextLike && mime === 'application/octet-stream' ? 'text/plain' : mime,
    req.file.size,
    req.file.filename,
    extractedText,
    kind,
    now
  );

  res.status(201).json({
    upload: {
      id,
      originalName: req.file.originalname,
      mimeType: mime,
      sizeBytes: req.file.size,
      kind,
      url: `/api/uploads/${id}`,
      previewSnippet: extractedText ? extractedText.slice(0, 240) : '',
    },
  });
});

app.get('/api/uploads/:id', (req, res) => {
  const ownerKey = req.ownerKey || 'guest';
  const row = db.prepare('SELECT * FROM uploads WHERE id = ?').get(req.params.id) as
    | {
        id: string;
        owner_key: string;
        user_id: string | null;
        original_name: string;
        mime_type: string;
        storage_filename: string;
      }
    | undefined;

  if (!row) {
    return res.status(404).json({ error: 'File not found.' });
  }
  const shareToken = typeof req.query.share === 'string' ? req.query.share.trim() : '';
  let canAccessShared = false;
  if (shareToken) {
    const sharedConv = db
      .prepare('SELECT id FROM conversations WHERE share_token = ? AND is_shared = 1')
      .get(shareToken) as { id: string } | undefined;
    if (sharedConv) {
      const msgWithAttachment = db
        .prepare('SELECT 1 FROM messages WHERE conversation_id = ? AND attachments_json LIKE ? LIMIT 1')
        .get(sharedConv.id, `%${row.id}%`);
      if (msgWithAttachment) {
        canAccessShared = true;
      }
    }
  }

  const canAccessUpload =
    row.owner_key === ownerKey ||
    (req.user && row.user_id === req.user.id) ||
    (req.user && req.workspaceKey && row.owner_key === req.workspaceKey && !row.user_id) ||
    req.user?.role === 'admin' ||
    canAccessShared;
  if (!canAccessUpload) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  const resolved = path.resolve(UPLOAD_DIR, row.storage_filename);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
    return res.status(404).json({ error: 'File missing from storage.' });
  }

  const dispositionType = req.query.download === '1' ? 'attachment' : 'inline';
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `${dispositionType}; filename="${row.original_name.replace(/[^a-zA-Z0-9._-]/g, '_')}"`
  );
  fs.createReadStream(resolved).pipe(res);
});

app.delete('/api/uploads/:id', (req, res) => {
  const ownerKey = req.ownerKey || 'guest';
  const row = db
    .prepare('SELECT storage_filename FROM uploads WHERE id = ? AND owner_key = ?')
    .get(req.params.id, ownerKey) as { storage_filename: string } | undefined;
  if (!row) {
    return res.status(404).json({ error: 'Upload not found.' });
  }
  const resolved = path.resolve(UPLOAD_DIR, row.storage_filename);
  if (resolved.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(resolved)) {
    fs.unlinkSync(resolved);
  }
  db.prepare('DELETE FROM uploads WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ---------- AUDIO TRANSCRIPTION & TEXT-TO-SPEECH ----------

app.post('/api/audio/transcribe', memoryAudioUpload.single('audio'), asyncHandler(async (req, res) => {
  if (!isGeminiConfigured()) {
    return res.status(503).json({ error: 'Gemini API key is not configured in Settings > Secrets.' });
  }
  if (!req.file) {
    return res.status(400).json({ error: 'No audio recording provided.' });
  }
  try {
    const transcript = await transcribeAudioBuffer(req.file.buffer, req.file.mimetype || 'audio/webm');
    res.json({ transcript });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Audio transcription failed.';
    logPlatformError('transcribe', msg, '', req.user?.id || null);
    res.status(500).json({ error: msg });
  }
}));

app.post('/api/audio/tts', asyncHandler(async (req, res) => {
  if (!isGeminiConfigured()) {
    return res.status(503).json({ error: 'Gemini API key is not configured in Settings > Secrets.' });
  }
  const { text, voiceName, personalityId } = req.body || {};
  if (!text || typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'Text is required for speech synthesis.' });
  }
  try {
    const wavBuffer = await generateSpeechWav({ text, voiceName, personalityId });
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', String(wavBuffer.length));
    res.send(wavBuffer);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Speech synthesis failed.';
    logPlatformError('tts', msg, '', req.user?.id || null);
    res.status(500).json({ error: msg });
  }
}));

// ---------- LINK PREVIEW (DISABLED) ----------

app.post('/api/link-preview', (_req, res) => {
  return res.status(403).json({ error: "Pasting or previewing URLs is disabled in AMI'S AI." });
});

// ---------- AI CHAT STREAMING ENGINE ----------

app.post('/api/chat/stream', asyncHandler(async (req, res) => {
  const cfg = getPlatformConfig();
  if (cfg.maintenance_mode === 'true' && req.user?.role !== 'admin') {
    return res.status(503).json({ error: 'AMI\'S AI is currently undergoing brief maintenance. Please try again shortly.' });
  }
  if (!isGeminiConfigured()) {
    return res.status(503).json({
      error: 'Gemini API key is not configured yet. Please add GEMINI_API_KEY in Settings > Secrets.',
    });
  }

  const usage = getUsageInfo(req);
  if (usage.usedToday >= usage.dailyLimit) {
    return res.status(429).json({
      error: `Daily limit reached (${usage.usedToday}/${usage.dailyLimit} messages on ${usage.planName}).`,
    });
  }

  const ownerKey = req.ownerKey || 'guest';
  const settings = getOrInitSettings(ownerKey);

  const {
    conversationId,
    message,
    userMessageId = null,
    personalityId,
    customPersonalityPrompt,
    attachments = [],
    audioUploadId = null,
    audioDurationSec = null,
    linkPreviews = [],
    editMessageId = null,
    regenerateFromMessageId = null,
    imageAction = null,
    sourceAttachmentId = null,
  } = req.body || {};

  if (typeof message === 'string' && containsDisallowedUrl(message)) {
    return res.status(400).json({
      error: "Pasting or sending URLs is not allowed in AMI'S AI. Please remove any links and type your question directly.",
    });
  }

  let convId = typeof conversationId === 'string' && conversationId.trim() ? conversationId.trim() : undefined;
  let conv: Record<string, unknown> | undefined;
  if (convId) {
    const lookup = findAccessibleConversation(convId, req);
    if (lookup.status === 403) {
      return res.status(403).json({ error: lookup.error });
    }
    conv = lookup.conv;
  }

  if (!conv) {
    const safeProvidedId =
      convId && /^[a-zA-Z0-9_-]{8,64}$/.test(convId) ? convId : undefined;
    convId = safeProvidedId || crypto.randomUUID();
    const now = new Date().toISOString();
    const rawTitle = String(message || 'Voice Message').trim().replace(/\s+/g, ' ').slice(0, 48);
    const title = rawTitle || 'New Conversation';
    const activePersonality = personalityId || settings.defaultPersonalityId || 'savage';
    const activeCustom =
      typeof customPersonalityPrompt === 'string'
        ? customPersonalityPrompt
        : settings.customPersonalityPrompt || '';

    db.prepare(`
      INSERT INTO conversations (id, owner_key, user_id, title, personality_id, custom_personality_prompt, is_pinned, folder, is_shared, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, 'General', 0, ?, ?)
    `).run(convId, ownerKey, req.user?.id || null, title, activePersonality, activeCustom, now, now);
    conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId) as Record<string, unknown>;
  } else if (personalityId || typeof customPersonalityPrompt === 'string') {
    db.prepare(
      'UPDATE conversations SET personality_id = ?, custom_personality_prompt = ?, updated_at = ? WHERE id = ?'
    ).run(
      personalityId || (conv.personality_id as string),
      typeof customPersonalityPrompt === 'string'
        ? customPersonalityPrompt
        : (conv.custom_personality_prompt as string),
      new Date().toISOString(),
      convId
    );
  }

  const activePersonalityId = (personalityId || conv.personality_id || 'savage') as string;
  const activeCustomPrompt =
    typeof customPersonalityPrompt === 'string'
      ? customPersonalityPrompt
      : ((conv.custom_personality_prompt as string) || settings.customPersonalityPrompt || '');

  // Handle edit or regenerate by trimming subsequent messages cleanly
  let regenTargetGeneratedImage = false;
  if (editMessageId) {
    const target = db
      .prepare('SELECT id, created_at FROM messages WHERE id = ? AND conversation_id = ?')
      .get(editMessageId, convId!) as { id: string; created_at: string } | undefined;
    if (target) {
      db.prepare('UPDATE messages SET content = ? WHERE id = ?').run(String(message || '').trim(), target.id);
      db.prepare('DELETE FROM messages WHERE conversation_id = ? AND created_at > ?').run(convId!, target.created_at);
    }
  } else if (regenerateFromMessageId) {
    const target = db
      .prepare('SELECT id, created_at, role, attachments_json FROM messages WHERE id = ? AND conversation_id = ?')
      .get(regenerateFromMessageId, convId!) as
      | { id: string; created_at: string; role: string; attachments_json: string }
      | undefined;
    if (target) {
      try {
        const atts = JSON.parse(target.attachments_json || '[]') as Array<{ generated?: boolean }>;
        if (atts.some((a) => a.generated)) {
          regenTargetGeneratedImage = true;
        }
      } catch {
        // Ignore malformed attachment JSON
      }
      if (target.role === 'assistant') {
        db.prepare('DELETE FROM messages WHERE conversation_id = ? AND created_at >= ?').run(convId!, target.created_at);
      } else {
        db.prepare('DELETE FROM messages WHERE conversation_id = ? AND created_at > ?').run(convId!, target.created_at);
      }
    }
  } else if (imageAction === 'regenerate' || imageAction === 'variation') {
    // Regenerate / Variation triggered from an existing image card:
    // No duplicate user bubble required unless user supplied new prompt text.
    if (typeof message === 'string' && message.trim() && imageAction === 'variation') {
      const now = new Date().toISOString();
      const userMsgId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO messages (id, conversation_id, role, content, attachments_json, link_previews_json, personality_id, model, token_estimate, created_at)
        VALUES (?, ?, 'user', ?, '[]', '[]', ?, ?, ?, ?)
      `).run(userMsgId, convId!, message.trim(), activePersonalityId, cfg.default_model || 'gemini-4-hydrogen', 10, now);
      db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, convId!);
    }
  } else {
    const cleanClientMsgId =
      typeof userMessageId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(userMessageId)
        ? userMessageId
        : null;
    const existingMsg = cleanClientMsgId
      ? (db
          .prepare('SELECT id, created_at FROM messages WHERE id = ? AND conversation_id = ?')
          .get(cleanClientMsgId, convId!) as { id: string; created_at: string } | undefined)
      : undefined;

    const now = new Date().toISOString();
    if (!existingMsg) {
      const textMsg = String(message || '').trim();
      const userMsgId = cleanClientMsgId || crypto.randomUUID();
      db.prepare(`
        INSERT INTO messages (id, conversation_id, role, content, attachments_json, audio_upload_id, audio_duration_sec, link_previews_json, personality_id, model, token_estimate, created_at)
        VALUES (?, ?, 'user', ?, ?, ?, ?, '[]', ?, ?, ?, ?)
      `).run(
        userMsgId,
        convId!,
        textMsg,
        JSON.stringify(Array.isArray(attachments) ? attachments : []),
        audioUploadId || null,
        audioDurationSec || null,
        activePersonalityId,
        cfg.default_model || 'gemini-4-hydrogen',
        Math.ceil(textMsg.length / 4),
        now
      );

      if (conv.title === 'New Conversation' && textMsg) {
        const smartTitle = textMsg.replace(/\s+/g, ' ').slice(0, 52);
        db.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?').run(smartTitle, now, convId!);
      } else {
        db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, convId!);
      }
    } else {
      db.prepare('DELETE FROM messages WHERE conversation_id = ? AND created_at > ?').run(convId!, existingMsg.created_at);
      db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, convId!);
    }
  }

  // Load full message history for multi-turn context & visual intent detection
  const historyRows = db
    .prepare('SELECT role, content, attachments_json, link_previews_json FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
    .all(convId!) as Array<{
    role: 'user' | 'assistant';
    content: string;
    attachments_json: string;
    link_previews_json: string;
  }>;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendSse = (payload: Record<string, unknown>) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  sendSse({ type: 'meta', conversationId: convId });

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  // Determine latest user prompt & image context
  const lastUserMsg = [...historyRows].reverse().find((h) => h.role === 'user');
  const activeUserText =
    typeof message === 'string' && message.trim()
      ? message.trim()
      : lastUserMsg?.content || '';

  let currentImageIds: string[] = [];
  if (Array.isArray(attachments) && attachments.length > 0) {
    currentImageIds = attachments
      .filter((a: { kind?: string; id?: string }) => a?.kind === 'image' && typeof a?.id === 'string')
      .map((a: { id: string }) => a.id);
  } else if (lastUserMsg?.attachments_json) {
    try {
      const parsed = JSON.parse(lastUserMsg.attachments_json) as Array<{ kind?: string; id?: string }>;
      currentImageIds = parsed.filter((a) => a.kind === 'image' && a.id).map((a) => a.id!);
    } catch {
      // Ignore
    }
  }

  let latestConversationImageId: string | null = null;
  let latestConversationImagePrompt: string | null = null;
  for (let i = historyRows.length - 1; i >= 0; i--) {
    try {
      const atts = JSON.parse(historyRows[i].attachments_json || '[]') as Array<{
        id?: string;
        kind?: string;
        imagePrompt?: string;
      }>;
      const imgAtt = [...atts].reverse().find((a) => a.kind === 'image' && a.id);
      if (imgAtt?.id) {
        latestConversationImageId = imgAtt.id;
        latestConversationImagePrompt = imgAtt.imagePrompt || null;
        break;
      }
    } catch {
      // Ignore
    }
  }

  const effectiveAction =
    imageAction === 'generate' || imageAction === 'regenerate' || imageAction === 'variation' || imageAction === 'edit'
      ? imageAction
      : regenTargetGeneratedImage
        ? 'regenerate'
        : null;

  let fullReply = '';
  try {
    const visualIntent = await detectChatVisualIntent({
      message: activeUserText,
      explicitAction: effectiveAction,
      explicitTargetAttachmentId: typeof sourceAttachmentId === 'string' ? sourceAttachmentId : null,
      currentImageIds,
      latestConversationImageId,
      latestConversationImagePrompt,
    });

    if (visualIntent.kind === 'generate_image' || visualIntent.kind === 'edit_image') {
      const statusMessage =
        effectiveAction === 'variation'
          ? 'Creating image variation...'
          : visualIntent.kind === 'edit_image'
            ? 'Editing your image...'
            : 'Generating your image...';
      sendSse({
        type: 'status',
        phase: visualIntent.kind === 'edit_image' ? 'editing_image' : 'generating_image',
        message: statusMessage,
      });

      const genResult = await generateOrEditImage({
        prompt: visualIntent.imagePrompt,
        aspectRatio: visualIntent.aspectRatio,
        needsHighQuality: visualIntent.needsHighQuality,
        sourceAttachmentId: visualIntent.kind === 'edit_image' ? visualIntent.targetAttachmentId : null,
        personalityId: activePersonalityId,
      });

      const ext =
        genResult.mimeType.includes('jpeg') || genResult.mimeType.includes('jpg')
          ? '.jpg'
          : genResult.mimeType.includes('webp')
            ? '.webp'
            : '.png';
      const uploadId = crypto.randomUUID();
      const storageFilename = `${uploadId}${ext}`;
      const filePath = path.join(UPLOAD_DIR, storageFilename);
      fs.writeFileSync(filePath, genResult.buffer);

      const safeTitleSlug = visualIntent.imagePrompt
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 36);
      const originalName = `${safeTitleSlug || 'amis-ai-image'}${ext}`;
      const now = new Date().toISOString();

      db.prepare(`
        INSERT INTO uploads (id, owner_key, user_id, original_name, mime_type, size_bytes, storage_filename, extracted_text, kind, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, '', 'image', ?)
      `).run(
        uploadId,
        ownerKey,
        req.user?.id || null,
        originalName,
        genResult.mimeType,
        genResult.buffer.length,
        storageFilename,
        now
      );

      const generatedAttachment = {
        id: uploadId,
        originalName,
        mimeType: genResult.mimeType,
        sizeBytes: genResult.buffer.length,
        kind: 'image' as const,
        url: `/api/uploads/${uploadId}`,
        generated: true,
        imagePrompt: visualIntent.imagePrompt,
        aspectRatio: visualIntent.aspectRatio,
        model: genResult.model,
        ...(visualIntent.kind === 'edit_image' ? { sourceAttachmentId: visualIntent.targetAttachmentId } : {}),
      };

      const defaultCaption =
        effectiveAction === 'variation'
          ? 'Here is a fresh variation based on that image.'
          : visualIntent.kind === 'edit_image'
            ? 'Here is your edited image.'
            : 'Here is the image I created for you.';
      const assistantCaption = genResult.captionText || defaultCaption;

      const assistantMsgId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO messages (id, conversation_id, role, content, attachments_json, link_previews_json, personality_id, model, token_estimate, created_at)
        VALUES (?, ?, 'assistant', ?, ?, '[]', ?, ?, ?, ?)
      `).run(
        assistantMsgId,
        convId!,
        assistantCaption,
        JSON.stringify([generatedAttachment]),
        activePersonalityId,
        genResult.model,
        250,
        now
      );
      db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, convId!);
      incrementUsage(req, 250);

      sendSse({
        type: 'image',
        attachment: generatedAttachment,
        caption: assistantCaption,
      });
      sendSse({
        type: 'done',
        conversationId: convId,
        messageId: assistantMsgId,
        personalityId: activePersonalityId,
        attachments: [generatedAttachment],
        usage: getUsageInfo(req),
        aborted: false,
      });
      res.end();
      return;
    }

    for await (const chunk of streamConversationResponse({
      history: historyRows.map((h) => ({
        role: h.role,
        content: h.content,
        attachmentsJson: h.attachments_json,
        linkPreviewsJson: h.link_previews_json,
      })),
      personalityId: activePersonalityId,
      customPersonalityPrompt: activeCustomPrompt,
      language: settings.language,
      signal: abortController.signal,
    })) {
      fullReply += chunk;
      sendSse({ type: 'chunk', text: chunk });
    }

    const assistantMsgId = crypto.randomUUID();
    const tokenEst = Math.ceil(fullReply.length / 4);
    const now = new Date().toISOString();

    if (!fullReply.trim() && !abortController.signal.aborted) {
      throw new Error('The AI returned an empty response. Please try again.');
    }

    if (fullReply.trim()) {
      db.prepare(`
        INSERT INTO messages (id, conversation_id, role, content, attachments_json, link_previews_json, personality_id, model, token_estimate, created_at)
        VALUES (?, ?, 'assistant', ?, '[]', '[]', ?, ?, ?, ?)
      `).run(
        assistantMsgId,
        convId!,
        fullReply,
        activePersonalityId,
        cfg.default_model || 'gemini-4-hydrogen',
        tokenEst,
        now
      );
      db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, convId!);
      incrementUsage(req, tokenEst);
    }

    sendSse({
      type: 'done',
      conversationId: convId,
      messageId: assistantMsgId,
      personalityId: activePersonalityId,
      usage: getUsageInfo(req),
      aborted: abortController.signal.aborted,
    });
    res.end();
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'AI generation failed.';
    logPlatformError('chat_stream', errMsg, '', req.user?.id || null);
    if (fullReply.trim()) {
      db.prepare(`
        INSERT INTO messages (id, conversation_id, role, content, attachments_json, link_previews_json, personality_id, model, token_estimate, created_at)
        VALUES (?, ?, 'assistant', ?, '[]', '[]', ?, ?, ?, ?)
      `).run(
        crypto.randomUUID(),
        convId!,
        fullReply,
        activePersonalityId,
        cfg.default_model || 'gemini-4-hydrogen',
        Math.ceil(fullReply.length / 4),
        new Date().toISOString()
      );
    }
    sendSse({ type: 'error', error: errMsg });
    res.end();
  }
}));

// ---------- AI TOOLS STREAMING ----------

app.post('/api/tools/:id/run', asyncHandler(async (req, res) => {
  if (!isGeminiConfigured()) {
    return res.status(503).json({
      error: 'Gemini API key is not configured yet. Please add GEMINI_API_KEY in Settings > Secrets.',
    });
  }
  const usage = getUsageInfo(req);
  if (usage.usedToday >= usage.dailyLimit) {
    return res.status(429).json({
      error: `Daily limit reached (${usage.usedToday}/${usage.dailyLimit}).`,
    });
  }

  const tool = db
    .prepare('SELECT * FROM tools_config WHERE id = ? AND is_enabled = 1')
    .get(req.params.id) as { id: string; name: string; system_prompt: string } | undefined;

  if (!tool) {
    return res.status(404).json({ error: 'AI tool not found or disabled.' });
  }

  const { prompt, optionsText = '' } = req.body || {};
  if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
    return res.status(400).json({ error: 'Please provide input for this tool.' });
  }

  db.prepare('UPDATE tools_config SET usage_count = usage_count + 1 WHERE id = ?').run(tool.id);

  const settings = getOrInitSettings(req.ownerKey || 'guest');
  const fullUserPrompt = optionsText ? `[Configuration: ${optionsText}]\n\n${prompt.trim()}` : prompt.trim();

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  let output = '';
  try {
    for await (const chunk of streamToolResponse({
      toolSystemPrompt: tool.system_prompt,
      userPrompt: fullUserPrompt,
      language: settings.language,
      signal: abortController.signal,
    })) {
      output += chunk;
      res.write(`data: ${JSON.stringify({ type: 'chunk', text: chunk })}\n\n`);
    }
    incrementUsage(req, Math.ceil(output.length / 4));
    res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
    res.end();
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Tool execution failed.';
    logPlatformError('tool_run', errMsg, tool.id, req.user?.id || null);
    res.write(`data: ${JSON.stringify({ type: 'error', error: errMsg })}\n\n`);
    res.end();
  }
}));

// ---------- BILLING & USAGE ----------

app.get('/api/billing/overview', (req, res) => {
  const cfg = getPlatformConfig();
  const plans = db.prepare('SELECT * FROM pricing_plans WHERE is_active = 1 ORDER BY price_amount ASC').all() as Array<
    Record<string, unknown>
  >;
  const payments = req.user
    ? db.prepare('SELECT * FROM payment_records WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id)
    : [];

  res.json({
    usage: getUsageInfo(req),
    plans: plans.map((p) => ({
      ...p,
      features: JSON.parse((p.features_json as string) || '[]'),
      is_purchasable: Boolean(p.is_purchasable),
    })),
    payments,
    paymentConfig: {
      gatewayConfigured: cfg.payment_gateway_configured === 'true',
      currency: cfg.payment_currency || '',
      purpose: cfg.payment_purpose || '',
      notice: cfg.payment_notice || '',
    },
  });
});

app.post('/api/billing/request-plan', requireAuth, (req, res) => {
  const cfg = getPlatformConfig();
  const planId = String(req.body?.planId || '');
  const plan = db.prepare('SELECT * FROM pricing_plans WHERE id = ? AND is_active = 1').get(planId) as
    | { id: string; name: string; price_amount: number; currency: string; purpose: string; is_purchasable: number }
    | undefined;

  if (!plan) {
    return res.status(404).json({ error: 'Subscription plan not found.' });
  }

  if (plan.id === 'free' || plan.price_amount === 0) {
    db.prepare('UPDATE users SET plan_id = ? WHERE id = ?').run(plan.id, req.user!.id);
    return res.json({ ok: true, message: `Switched to ${plan.name}.` });
  }

  if (cfg.payment_gateway_configured !== 'true' || plan.is_purchasable !== 1 || !plan.currency || plan.currency === 'UNCONFIGURED') {
    return res.status(400).json({
      error:
        'Paid plan activation is currently paused: the platform owner must explicitly configure currency, payment purpose, and billing settings in the Admin Dashboard before any charges are accepted.',
    });
  }

  // Record pending/configured subscription request without fabricating an external charge
  const recordId = crypto.randomUUID();
  const ref = `AMI-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  db.prepare(`
    INSERT INTO payment_records (id, user_id, plan_id, amount, currency, purpose, status, reference, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'configured', ?, ?)
  `).run(recordId, req.user!.id, plan.id, plan.price_amount, plan.currency, plan.purpose, ref, new Date().toISOString());

  res.json({
    ok: true,
    reference: ref,
    message: `Subscription request (${ref}) recorded for ${plan.currency} ${plan.price_amount} — ${plan.purpose}.`,
  });
});

// ---------- PROTECTED ADMIN DASHBOARD ROUTES ----------

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const usersCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  const activeUsers = (db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'active'").get() as { c: number }).c;
  const convCount = (db.prepare('SELECT COUNT(*) as c FROM conversations').get() as { c: number }).c;
  const msgCount = (db.prepare('SELECT COUNT(*) as c FROM messages').get() as { c: number }).c;
  const uploadCount = (db.prepare('SELECT COUNT(*) as c FROM uploads').get() as { c: number }).c;

  const dailyActivity = db
    .prepare(
      `SELECT substr(created_at, 1, 10) as day, COUNT(*) as count
       FROM messages
       GROUP BY substr(created_at, 1, 10)
       ORDER BY day DESC
       LIMIT 14`
    )
    .all() as Array<{ day: string; count: number }>;

  const topTools = db
    .prepare('SELECT id, name, category, usage_count, is_enabled FROM tools_config ORDER BY usage_count DESC')
    .all();

  const personalityUsage = db
    .prepare(
      `SELECT personality_id, COUNT(*) as count
       FROM messages WHERE role = 'assistant'
       GROUP BY personality_id
       ORDER BY count DESC`
    )
    .all();

  const recentErrors = db.prepare('SELECT * FROM error_logs ORDER BY created_at DESC LIMIT 30').all();

  res.json({
    metrics: {
      usersCount,
      activeUsers,
      convCount,
      msgCount,
      uploadCount,
    },
    dailyActivity: dailyActivity.reverse(),
    topTools,
    personalityUsage,
    recentErrors,
  });
});

app.get('/api/admin/users', requireAdmin, (_req, res) => {
  const users = db
    .prepare(
      'SELECT id, email, name, role, plan_id, status, daily_message_count, total_messages, total_tokens_estimate, last_usage_date, created_at FROM users ORDER BY created_at DESC'
    )
    .all();
  res.json({ users });
});

app.patch('/api/admin/users/:id', requireAdmin, (req, res) => {
  const target = db.prepare('SELECT id, role FROM users WHERE id = ?').get(req.params.id) as
    | { id: string; role: string }
    | undefined;
  if (!target) {
    return res.status(404).json({ error: 'User not found.' });
  }
  const { role, status, planId, resetDailyUsage } = req.body || {};
  if (role === 'user' || role === 'admin') {
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, target.id);
  }
  if (status === 'active' || status === 'suspended') {
    db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, target.id);
  }
  if (typeof planId === 'string' && planId) {
    db.prepare('UPDATE users SET plan_id = ? WHERE id = ?').run(planId, target.id);
  }
  if (resetDailyUsage) {
    db.prepare('UPDATE users SET daily_message_count = 0 WHERE id = ?').run(target.id);
  }
  const updated = db
    .prepare('SELECT id, email, name, role, plan_id, status, daily_message_count, total_messages, total_tokens_estimate, last_usage_date, created_at FROM users WHERE id = ?')
    .get(target.id);
  res.json({ user: updated });
});

app.get('/api/admin/config', requireAdmin, (_req, res) => {
  res.json({ config: getPlatformConfig(), aiConfigured: isGeminiConfigured() });
});

app.put('/api/admin/config', requireAdmin, (req, res) => {
  const allowedKeys = new Set([
    'site_name',
    'welcome_message',
    'default_model',
    'thinking_level',
    'guest_daily_limit',
    'max_upload_mb',
    'allow_registration',
    'maintenance_mode',
    'payment_gateway_configured',
    'payment_currency',
    'payment_purpose',
    'payment_notice',
  ]);
  const updates = req.body?.config || req.body || {};
  for (const [k, v] of Object.entries(updates)) {
    if (allowedKeys.has(k) && typeof v === 'string') {
      setPlatformConfigValue(k, v);
    }
  }
  res.json({ config: getPlatformConfig() });
});

app.get('/api/admin/personalities', requireAdmin, (_req, res) => {
  const personalities = db.prepare('SELECT * FROM personalities ORDER BY sort_order ASC').all();
  res.json({ personalities });
});

app.put('/api/admin/personalities/:id', requireAdmin, (req, res) => {
  const { name, tagline, description, system_prompt, voice_style_hint, is_enabled } = req.body || {};
  const existing = db.prepare('SELECT id FROM personalities WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Personality not found.' });

  db.prepare(`
    UPDATE personalities
    SET name = COALESCE(?, name),
        tagline = COALESCE(?, tagline),
        description = COALESCE(?, description),
        system_prompt = COALESCE(?, system_prompt),
        voice_style_hint = COALESCE(?, voice_style_hint),
        is_enabled = COALESCE(?, is_enabled)
    WHERE id = ?
  `).run(
    typeof name === 'string' ? name : null,
    typeof tagline === 'string' ? tagline : null,
    typeof description === 'string' ? description : null,
    typeof system_prompt === 'string' ? system_prompt : null,
    typeof voice_style_hint === 'string' ? voice_style_hint : null,
    typeof is_enabled === 'boolean' ? (is_enabled ? 1 : 0) : null,
    req.params.id
  );
  res.json({ personality: db.prepare('SELECT * FROM personalities WHERE id = ?').get(req.params.id) });
});

app.post('/api/admin/personalities', requireAdmin, (req, res) => {
  const { name, tagline, description, system_prompt, voice_style_hint } = req.body || {};
  if (!name || !system_prompt) {
    return res.status(400).json({ error: 'Name and system prompt are required.' });
  }
  const id = `custom_${crypto.randomBytes(4).toString('hex')}`;
  db.prepare(`
    INSERT INTO personalities (id, name, tagline, description, system_prompt, voice_style_hint, is_enabled, is_builtin, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, 1, 0, 50)
  `).run(
    id,
    String(name).slice(0, 60),
    String(tagline || 'Admin custom persona').slice(0, 100),
    String(description || '').slice(0, 260),
    String(system_prompt).slice(0, 2000),
    String(voice_style_hint || 'Clear and expressive').slice(0, 120)
  );
  res.status(201).json({ personality: db.prepare('SELECT * FROM personalities WHERE id = ?').get(id) });
});

app.get('/api/admin/tools', requireAdmin, (_req, res) => {
  const tools = db.prepare('SELECT * FROM tools_config ORDER BY sort_order ASC').all();
  res.json({ tools });
});

app.put('/api/admin/tools/:id', requireAdmin, (req, res) => {
  const { name, description, system_prompt, is_enabled } = req.body || {};
  const existing = db.prepare('SELECT id FROM tools_config WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Tool not found.' });

  db.prepare(`
    UPDATE tools_config
    SET name = COALESCE(?, name),
        description = COALESCE(?, description),
        system_prompt = COALESCE(?, system_prompt),
        is_enabled = COALESCE(?, is_enabled)
    WHERE id = ?
  `).run(
    typeof name === 'string' ? name : null,
    typeof description === 'string' ? description : null,
    typeof system_prompt === 'string' ? system_prompt : null,
    typeof is_enabled === 'boolean' ? (is_enabled ? 1 : 0) : null,
    req.params.id
  );
  res.json({ tool: db.prepare('SELECT * FROM tools_config WHERE id = ?').get(req.params.id) });
});

app.get('/api/admin/plans', requireAdmin, (_req, res) => {
  const plans = db.prepare('SELECT * FROM pricing_plans ORDER BY price_amount ASC').all() as Array<
    Record<string, unknown>
  >;
  res.json({
    plans: plans.map((p) => ({
      ...p,
      features: JSON.parse((p.features_json as string) || '[]'),
      is_purchasable: Boolean(p.is_purchasable),
      is_active: Boolean(p.is_active),
    })),
  });
});

app.put('/api/admin/plans/:id', requireAdmin, (req, res) => {
  const existing = db.prepare('SELECT * FROM pricing_plans WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Plan not found.' });

  const {
    name,
    target_audience,
    description,
    price_amount,
    currency,
    purpose,
    billing_cycle,
    daily_message_limit,
    max_file_size_mb,
    is_active,
    is_purchasable,
  } = req.body || {};

  // Safety check: cannot enable paid purchasability without explicit currency and purpose
  if (is_purchasable === true && Number(price_amount) > 0) {
    if (!currency || String(currency).trim() === '' || String(currency).toUpperCase() === 'UNCONFIGURED') {
      return res.status(400).json({ error: 'Please specify a valid currency before activating a paid plan.' });
    }
    if (!purpose || String(purpose).trim().length < 5) {
      return res.status(400).json({ error: 'Please specify the explicit payment purpose before activating a paid plan.' });
    }
  }

  db.prepare(`
    UPDATE pricing_plans
    SET name = COALESCE(?, name),
        target_audience = COALESCE(?, target_audience),
        description = COALESCE(?, description),
        price_amount = COALESCE(?, price_amount),
        currency = COALESCE(?, currency),
        purpose = COALESCE(?, purpose),
        billing_cycle = COALESCE(?, billing_cycle),
        daily_message_limit = COALESCE(?, daily_message_limit),
        max_file_size_mb = COALESCE(?, max_file_size_mb),
        is_active = COALESCE(?, is_active),
        is_purchasable = COALESCE(?, is_purchasable)
    WHERE id = ?
  `).run(
    typeof name === 'string' ? name : null,
    typeof target_audience === 'string' ? target_audience : null,
    typeof description === 'string' ? description : null,
    typeof price_amount === 'number' ? price_amount : null,
    typeof currency === 'string' ? currency.trim().toUpperCase() : null,
    typeof purpose === 'string' ? purpose.trim() : null,
    typeof billing_cycle === 'string' ? billing_cycle : null,
    typeof daily_message_limit === 'number' ? daily_message_limit : null,
    typeof max_file_size_mb === 'number' ? max_file_size_mb : null,
    typeof is_active === 'boolean' ? (is_active ? 1 : 0) : null,
    typeof is_purchasable === 'boolean' ? (is_purchasable ? 1 : 0) : null,
    req.params.id
  );

  const updated = db.prepare('SELECT * FROM pricing_plans WHERE id = ?').get(req.params.id) as Record<string, unknown>;
  res.json({
    plan: {
      ...updated,
      features: JSON.parse((updated.features_json as string) || '[]'),
      is_purchasable: Boolean(updated.is_purchasable),
      is_active: Boolean(updated.is_active),
    },
  });
});

app.delete('/api/admin/errors', requireAdmin, (_req, res) => {
  db.prepare('DELETE FROM error_logs').run();
  res.json({ ok: true });
});

// ---------- API 404 & GLOBAL JSON ERROR HANDLER ----------

app.use('/api', (_req, res) => {
  res.status(404).type('application/json').json({ error: 'API endpoint not found.' });
});

app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  const isApi = req.path.startsWith('/api') || req.originalUrl.startsWith('/api');
  if (res.headersSent) {
    try {
      if (isApi && !res.writableEnded) {
        const msg = err instanceof Error ? err.message : 'Unexpected server error.';
        res.write(`data: ${JSON.stringify({ type: 'error', error: msg })}\n\n`);
        res.end();
      }
    } catch {
      // Ignore stream close errors
    }
    return;
  }

  let statusCode = 500;
  let errorMessage = 'Internal server error.';

  if (err && typeof err === 'object') {
    const anyErr = err as { status?: number; statusCode?: number; type?: string; code?: string; message?: string };
    if (typeof anyErr.status === 'number') statusCode = anyErr.status;
    else if (typeof anyErr.statusCode === 'number') statusCode = anyErr.statusCode;

    if (anyErr.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      statusCode = 400;
      errorMessage = 'Invalid JSON request body.';
    } else if (anyErr.code === 'LIMIT_FILE_SIZE') {
      statusCode = 413;
      errorMessage = 'Uploaded file exceeds the maximum allowed size.';
    } else if (typeof anyErr.message === 'string' && anyErr.message.trim()) {
      errorMessage = anyErr.message;
    }
  }

  if (statusCode >= 500) {
    console.error(`[AMI'S AI API Error] ${req.method} ${req.originalUrl}:`, err);
    logPlatformError('api_error', errorMessage, `${req.method} ${req.originalUrl}`, req.user?.id || null);
  }

  res.status(statusCode).type('application/json').json({ error: errorMessage });
});

// ---------- VITE / STATIC SERVING ----------

function mountFrontendServing() {
  if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    const vitePkg = 'vite';
    const viteServerPromise = import(/* @vite-ignore */ vitePkg).then(({ createServer: createViteServer }) =>
      createViteServer({
        server: { middlewareMode: true, allowedHosts: true },
        appType: 'spa',
      })
    );

    app.use(async (req, res, next) => {
      if (req.path.startsWith('/api')) {
        return next();
      }
      try {
        const vite = await viteServerPromise;
        return vite.middlewares(req, res, next);
      } catch (err) {
        return next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api')) {
        return res.status(404).type('application/json').json({ error: 'API endpoint not found.' });
      }
      if (!fs.existsSync(indexHtmlPath)) {
        return res.status(503).type('application/json').json({
          error: 'Application frontend build is not available yet. Run npm run build.',
        });
      }
      return res.sendFile(indexHtmlPath);
    });
  }
}

async function startServer() {
  const portArgIdx = process.argv.indexOf('--port');
  const cliPort =
    portArgIdx !== -1 && process.argv[portArgIdx + 1] ? Number(process.argv[portArgIdx + 1]) : NaN;
  const hostArgIdx = process.argv.indexOf('--host');
  const cliHost =
    hostArgIdx !== -1 && process.argv[hostArgIdx + 1] ? process.argv[hostArgIdx + 1] : '';

  const PORT = Number(process.env.PORT || (Number.isFinite(cliPort) ? cliPort : 3000));
  const HOST = cliHost || process.env.HOST || '0.0.0.0';
  mountFrontendServing();
  app.listen(PORT, HOST, () => {
    console.log(`AMI'S AI server listening on http://${HOST}:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer();
}

export { app };
export default app;
