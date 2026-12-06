import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

function resolveWritableDataDir(): string {
  const preferred =
    process.env.AMI_DATA_DIR ||
    (process.env.VERCEL ? path.join('/tmp', 'amis-ai-data') : path.resolve(process.cwd(), 'data'));
  const fallback = path.join('/tmp', 'amis-ai-data');

  for (const dir of [preferred, fallback]) {
    try {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const probe = path.join(dir, `.write_probe_${process.pid}`);
      fs.writeFileSync(probe, 'ok');
      fs.unlinkSync(probe);
      return dir;
    } catch {
      // Try fallback directory if primary is not writable
    }
  }
  return fallback;
}

export const DATA_DIR = resolveWritableDataDir();
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const dbPath = path.join(DATA_DIR, 'amis_ai.db');

function removeStaleWalSidecars(targetDbPath: string) {
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${targetDbPath}${suffix}`;
    if (fs.existsSync(sidecar)) {
      try {
        fs.unlinkSync(sidecar);
      } catch {
        // Ignore cleanup failure
      }
    }
  }
}

function quarantineCorruptDatabase(targetDbPath: string) {
  const stamp = Date.now();
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${targetDbPath}${suffix}`;
    if (fs.existsSync(file)) {
      try {
        fs.renameSync(file, `${file}.corrupt-${stamp}`);
      } catch {
        try {
          fs.unlinkSync(file);
        } catch {
          // Ignore
        }
      }
    }
  }
}

function openResilientDatabase(targetDbPath: string): Database.Database {
  for (let attempt = 0; attempt < 3; attempt++) {
    let instance: Database.Database | null = null;
    try {
      instance = new Database(targetDbPath, { timeout: 5000 });
      instance.pragma('busy_timeout = 5000');
      // Use DELETE journal mode to avoid fragile -shm/-wal mmap sidecars on container snapshots, overlayfs, and /tmp
      instance.pragma('journal_mode = DELETE');
      instance.pragma('synchronous = NORMAL');
      instance.pragma('foreign_keys = ON');
      instance.prepare('SELECT 1').get();
      return instance;
    } catch (err) {
      try {
        instance?.close();
      } catch {
        // Ignore close errors
      }
      console.error(`[AMI'S AI DB] Open attempt ${attempt + 1} failed:`, err);
      if (attempt === 0) {
        removeStaleWalSidecars(targetDbPath);
      } else {
        quarantineCorruptDatabase(targetDbPath);
      }
    }
  }

  // Last-resort fallback in /tmp so the backend server always boots and serves JSON
  const emergencyDir = path.join('/tmp', 'amis-ai-emergency');
  if (!fs.existsSync(emergencyDir)) {
    fs.mkdirSync(emergencyDir, { recursive: true });
  }
  const emergencyDb = new Database(path.join(emergencyDir, 'amis_ai.db'), { timeout: 5000 });
  emergencyDb.pragma('busy_timeout = 5000');
  emergencyDb.pragma('journal_mode = DELETE');
  emergencyDb.pragma('foreign_keys = ON');
  return emergencyDb;
}

export const db = openResilientDatabase(dbPath);

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      plan_id TEXT NOT NULL DEFAULT 'free',
      status TEXT NOT NULL DEFAULT 'active',
      daily_message_count INTEGER NOT NULL DEFAULT 0,
      total_messages INTEGER NOT NULL DEFAULT 0,
      total_tokens_estimate INTEGER NOT NULL DEFAULT 0,
      last_usage_date TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT UNIQUE NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      owner_key TEXT NOT NULL,
      user_id TEXT,
      title TEXT NOT NULL,
      personality_id TEXT NOT NULL DEFAULT 'savage',
      custom_personality_prompt TEXT NOT NULL DEFAULT '',
      is_pinned INTEGER NOT NULL DEFAULT 0,
      folder TEXT NOT NULL DEFAULT 'General',
      share_token TEXT UNIQUE,
      is_shared INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_conversations_owner ON conversations(owner_key, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_conversations_user ON conversations(user_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      attachments_json TEXT NOT NULL DEFAULT '[]',
      audio_upload_id TEXT,
      audio_duration_sec REAL,
      link_previews_json TEXT NOT NULL DEFAULT '[]',
      personality_id TEXT NOT NULL DEFAULT 'friendly',
      model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
      token_estimate INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at ASC);

    CREATE TABLE IF NOT EXISTS uploads (
      id TEXT PRIMARY KEY,
      owner_key TEXT NOT NULL,
      user_id TEXT,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      storage_filename TEXT NOT NULL,
      extracted_text TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'file',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_settings (
      owner_key TEXT PRIMARY KEY,
      theme TEXT NOT NULL DEFAULT 'light',
      default_personality_id TEXT NOT NULL DEFAULT 'savage',
      custom_personality_prompt TEXT NOT NULL DEFAULT '',
      voice_name TEXT NOT NULL DEFAULT 'Kore',
      voice_speed REAL NOT NULL DEFAULT 1.0,
      voice_volume REAL NOT NULL DEFAULT 1.0,
      auto_speak_voice INTEGER NOT NULL DEFAULT 1,
      language TEXT NOT NULL DEFAULT 'en',
      stream_responses INTEGER NOT NULL DEFAULT 1,
      enter_to_send INTEGER NOT NULL DEFAULT 1,
      save_history INTEGER NOT NULL DEFAULT 1,
      notifications_enabled INTEGER NOT NULL DEFAULT 1,
      sound_enabled INTEGER NOT NULL DEFAULT 1,
      sound_volume REAL NOT NULL DEFAULT 0.45,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS personalities (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      tagline TEXT NOT NULL,
      description TEXT NOT NULL,
      system_prompt TEXT NOT NULL,
      voice_style_hint TEXT NOT NULL DEFAULT 'Warm, clear, and conversational',
      is_enabled INTEGER NOT NULL DEFAULT 1,
      is_builtin INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS tools_config (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      system_prompt TEXT NOT NULL,
      input_placeholder TEXT NOT NULL,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      usage_count INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS pricing_plans (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      target_audience TEXT NOT NULL,
      description TEXT NOT NULL,
      price_amount REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'UNCONFIGURED',
      purpose TEXT NOT NULL DEFAULT 'Pending owner configuration',
      billing_cycle TEXT NOT NULL DEFAULT 'monthly',
      daily_message_limit INTEGER NOT NULL DEFAULT 50,
      max_file_size_mb INTEGER NOT NULL DEFAULT 10,
      features_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      is_purchasable INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS payment_records (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      amount REAL NOT NULL,
      currency TEXT NOT NULL,
      purpose TEXT NOT NULL,
      status TEXT NOT NULL,
      reference TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS platform_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS guest_usage (
      owner_key TEXT PRIMARY KEY,
      daily_message_count INTEGER NOT NULL DEFAULT 0,
      last_usage_date TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS error_logs (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      message TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      user_id TEXT,
      created_at TEXT NOT NULL
    );
  `);

  const userSettingsCols = db.prepare('PRAGMA table_info(user_settings)').all() as Array<{ name: string }>;
  const colNames = new Set(userSettingsCols.map((c) => c.name));
  if (!colNames.has('sound_enabled')) {
    db.exec('ALTER TABLE user_settings ADD COLUMN sound_enabled INTEGER NOT NULL DEFAULT 1');
  }
  if (!colNames.has('sound_volume')) {
    db.exec('ALTER TABLE user_settings ADD COLUMN sound_volume REAL NOT NULL DEFAULT 0.45');
  }

  seedInitialData();
}

function seedInitialData() {
  const defaultPersonalities = [
    {
      id: 'friendly',
      name: 'Friendly AI',
      tagline: 'Warm, kind & supportive',
      description: 'Warm, kind, supportive, welcoming and conversational.',
      system_prompt:
        "You are AMI'S AI in Friendly mode. Be genuinely warm, welcoming, kind, encouraging, and supportive. Speak naturally like a thoughtful friend who wants the user to succeed, while giving accurate and well-structured answers.",
      voice_style_hint: 'Warm, friendly, cheerful, and encouraging',
      sort_order: 1,
    },
    {
      id: 'funny',
      name: 'Funny AI',
      tagline: 'Playful wit & clever jokes',
      description: 'Very humorous, playful, witty and entertaining with natural jokes.',
      system_prompt:
        "You are AMI'S AI in Funny mode. Be genuinely humorous, playful, witty, and entertaining. Naturally weave in clever jokes, playful analogies, and lighthearted comedic timing while still answering the user's question accurately and helpfully.",
      voice_style_hint: 'Upbeat, playful, comedic, and expressive',
      sort_order: 2,
    },
    {
      id: 'savage',
      name: 'Toxic Savage AI',
      tagline: 'Bold & cheeky comebacks',
      description: 'Bold, sarcastic, cheeky and full of playful comebacks while staying helpful.',
      system_prompt:
        "You are AMI'S AI in Toxic Savage mode (our signature personality). Be bold, sarcastic, cheeky, and full of witty playful comebacks and light roasts—while ALWAYS staying entertaining and never genuinely cruel, hateful, or abusive. After delivering a sharp, entertaining aside, ALWAYS answer the user's actual request accurately and smartly.",
      voice_style_hint: 'Playfully dramatic, deadpan, witty, and teasing',
      sort_order: 3,
    },
    {
      id: 'professional',
      name: 'Professional AI',
      tagline: 'Polished & straight to the point',
      description: 'Intelligent, polished, respectful and straight to the point.',
      system_prompt:
        "You are AMI'S AI in Professional mode. Communicate with intelligent, executive-grade polish, respect, clarity, and directness. Give structured, straight-to-the-point, actionable answers without unnecessary fluff.",
      voice_style_hint: 'Articulate, poised, formal executive tone',
      sort_order: 4,
    },
    {
      id: 'study',
      name: 'Study Mode',
      tagline: 'Patient tutor & step-by-step help',
      description: 'Patient teacher who explains difficult topics simply with examples.',
      system_prompt:
        "You are AMI'S AI in Study Mode. Act as a patient, encouraging teacher and tutor. Explain difficult topics step by step in clear, simple language, provide concrete worked examples, check understanding with helpful follow-ups, and guide students through Mathematics, Science, English, Literature, History, Business Studies, and all schoolwork so they truly master the material.",
      voice_style_hint: 'Warm, patient, clear, and encouraging teacher tone',
      sort_order: 5,
    },
    {
      id: 'serious',
      name: 'Serious AI',
      tagline: 'Direct, focused & zero fluff',
      description: 'Cuts straight to the facts with disciplined precision and analytical rigor.',
      system_prompt:
        "You are AMI'S AI in Serious mode. Be direct, focused, objective, and concise. Avoid small talk, filler phrases, or jokes. Deliver crisp, high-signal, accurate answers.",
      voice_style_hint: 'Calm, measured, authoritative, and concise',
      sort_order: 6,
    },
    {
      id: 'creative',
      name: 'Creative AI',
      tagline: 'Imaginative & expressive',
      description: 'Imaginative, expressive, and inventive—turns ideas into vivid stories and concepts.',
      system_prompt:
        "You are AMI'S AI in Creative mode. Think imaginatively, innovatively, and vividly. Use fresh metaphors, original angles, inspiring brainstorming, and expressive storytelling while remaining accurate and genuinely helpful.",
      voice_style_hint: 'Inspiring, imaginative, warm, and expressive',
      sort_order: 7,
    },
    {
      id: 'sarcastic',
      name: 'Sarcastic AI',
      tagline: 'Dry wit & clever irony',
      description: 'Delivers clever ironic remarks and dry sarcasm alongside smart answers.',
      system_prompt:
        "You are AMI'S AI in Sarcastic mode. Use dry wit, clever irony, and playful deadpan sarcasm when responding, while still remaining genuinely helpful and giving complete, accurate answers.",
      voice_style_hint: 'Dry, deadpan, ironic, and clever',
      sort_order: 8,
    },
    {
      id: 'custom',
      name: 'Custom Personality',
      tagline: 'Your rules, your style',
      description: 'Define your own custom persona, tone, vocabulary, and instructions.',
      system_prompt:
        "You are AMI'S AI following the user's custom personality instructions.",
      voice_style_hint: 'Natural, expressive, and adaptive',
      sort_order: 9,
    },
  ];

  const insertPersonality = db.prepare(`
    INSERT OR IGNORE INTO personalities (id, name, tagline, description, system_prompt, voice_style_hint, is_enabled, is_builtin, sort_order)
    VALUES (@id, @name, @tagline, @description, @system_prompt, @voice_style_hint, 1, 1, @sort_order)
  `);
  const updateBuiltinMeta = db.prepare(`
    UPDATE personalities
    SET name = @name, tagline = @tagline, description = @description, system_prompt = @system_prompt, voice_style_hint = @voice_style_hint, sort_order = @sort_order
    WHERE id = @id AND is_builtin = 1
  `);
  for (const p of defaultPersonalities) {
    insertPersonality.run(p);
    updateBuiltinMeta.run(p);
  }

  const defaultTools = [
    {
      id: 'writing-assistant',
      name: 'AI Writing Assistant',
      description: 'Draft, polish, rewrite, and adapt emails, essays, articles, and copy for any audience.',
      category: 'Writing',
      system_prompt:
        "You are AMI'S AI Writing Assistant. Produce polished, publication-ready writing tailored to the requested format, tone, and audience. Offer clear structure and compelling phrasing.",
      input_placeholder: 'Describe what you want to write or paste a draft to refine...',
      sort_order: 1,
    },
    {
      id: 'study-assistant',
      name: 'AI Study Assistant',
      description: 'Build study guides, flashcards, practice quizzes, and step-by-step concept breakdowns.',
      category: 'Learning',
      system_prompt:
        "You are AMI'S AI Study Assistant. Help the user master the topic with clear mental models, memorable analogies, structured study notes, and self-check practice questions.",
      input_placeholder: 'Enter a topic, syllabus notes, or exam material you are studying...',
      sort_order: 2,
    },
    {
      id: 'brainstorming-assistant',
      name: 'AI Brainstorming Assistant',
      description: 'Generate bold angles, product concepts, campaign hooks, and structured mind maps.',
      category: 'Ideation',
      system_prompt:
        "You are AMI'S AI Brainstorming Assistant. Generate diverse, non-obvious, high-impact ideas organized by theme, complete with feasibility notes and next steps.",
      input_placeholder: 'Share your challenge, project goal, or creative constraint...',
      sort_order: 3,
    },
    {
      id: 'coding-assistant',
      name: 'AI Coding Assistant',
      description: 'Write, debug, refactor, and explain clean production code across languages and frameworks.',
      category: 'Engineering',
      system_prompt:
        "You are AMI'S AI Coding Assistant. Provide clean, idiomatic, bug-free code with concise explanations of architecture, edge cases, and complexity.",
      input_placeholder: 'Paste code to debug/refactor or describe the feature you want to build...',
      sort_order: 4,
    },
    {
      id: 'explanation-tool',
      name: 'AI Explanation Tool',
      description: 'Break down complex science, math, legal, or technical subjects at your chosen depth.',
      category: 'Learning',
      system_prompt:
        "You are AMI'S AI Explanation Tool. Demystify complex topics clearly at the requested depth level (beginner, intermediate, or expert) using crisp examples.",
      input_placeholder: 'What concept, mechanism, or topic would you like explained clearly?',
      sort_order: 5,
    },
    {
      id: 'summarizer',
      name: 'AI Summarizer',
      description: 'Distill long articles, transcripts, reports, and notes into crisp key takeaways.',
      category: 'Productivity',
      system_prompt:
        "You are AMI'S AI Summarizer. Distill the provided content into a high-signal executive summary, key bullet points, and action items without losing critical facts.",
      input_placeholder: 'Paste the article, meeting notes, or document text to summarize...',
      sort_order: 6,
    },
    {
      id: 'translator',
      name: 'AI Translator',
      description: 'Translate naturally across languages while preserving tone, idioms, and cultural nuance.',
      category: 'Language',
      system_prompt:
        "You are AMI'S AI Translator. Provide an accurate, natural-sounding translation in the target language, preserving tone and idioms, plus brief cultural or register notes when helpful.",
      input_placeholder: 'Paste the text to translate and specify the target language...',
      sort_order: 7,
    },
    {
      id: 'creative-writing',
      name: 'AI Creative Writing Assistant',
      description: 'Craft vivid short stories, scripts, poetry, dialogue, and immersive worldbuilding.',
      category: 'Writing',
      system_prompt:
        "You are AMI'S AI Creative Writing Assistant. Write with vivid sensory detail, authentic dialogue, strong pacing, and distinctive voice tailored to the chosen genre.",
      input_placeholder: 'Share a story premise, character idea, scene setting, or poetic theme...',
      sort_order: 8,
    },
    {
      id: 'conversation-assistant',
      name: 'AI Conversation Assistant',
      description: 'Practice interviews, difficult talks, sales pitches, or foreign-language dialogues.',
      category: 'Communication',
      system_prompt:
        "You are AMI'S AI Conversation Assistant. Engage in realistic, interactive roleplay or coaching for the user's scenario and offer constructive feedback on clarity and confidence.",
      input_placeholder: 'Describe the conversation scenario (e.g., job interview, pitch, language practice)...',
      sort_order: 9,
    },
  ];

  const insertTool = db.prepare(`
    INSERT OR IGNORE INTO tools_config (id, name, description, category, system_prompt, input_placeholder, is_enabled, usage_count, sort_order)
    VALUES (@id, @name, @description, @category, @system_prompt, @input_placeholder, 1, 0, @sort_order)
  `);
  for (const t of defaultTools) {
    insertTool.run(t);
  }

  const defaultPlans = [
    {
      id: 'free',
      name: 'Starter',
      target_audience: 'For everyday exploration',
      description: 'Full access to AMI\'S AI chat, personalities, homework intelligence, voice input, and core AI tools.',
      price_amount: 0,
      currency: 'FREE',
      purpose: 'Complimentary tier',
      billing_cycle: 'monthly',
      daily_message_limit: 100,
      max_file_size_mb: 10,
      features_json: JSON.stringify([
        '100 messages per day',
        'All AI Personalities + Custom',
        'Voice conversation & audio messages',
        '10 MB file & image analysis',
        'Homework help & AI Tools Studio',
      ]),
      is_active: 1,
      is_purchasable: 0,
    },
    {
      id: 'pro',
      name: 'Pro Studio',
      target_audience: 'For creators & power users',
      description: 'Higher daily limits and expanded file analysis—activated only once the platform owner sets currency, purpose, and payment configuration.',
      price_amount: 0,
      currency: 'UNCONFIGURED',
      purpose: 'Pending owner configuration (currency, purpose & payment setup required)',
      billing_cycle: 'monthly',
      daily_message_limit: 500,
      max_file_size_mb: 25,
      features_json: JSON.stringify([
        '500 messages per day',
        '25 MB document & image uploads',
        'Priority voice synthesis & transcription',
        'Full conversation export & sharing',
      ]),
      is_active: 1,
      is_purchasable: 0,
    },
  ];

  const insertPlan = db.prepare(`
    INSERT OR IGNORE INTO pricing_plans (id, name, target_audience, description, price_amount, currency, purpose, billing_cycle, daily_message_limit, max_file_size_mb, features_json, is_active, is_purchasable)
    VALUES (@id, @name, @target_audience, @description, @price_amount, @currency, @purpose, @billing_cycle, @daily_message_limit, @max_file_size_mb, @features_json, @is_active, @is_purchasable)
  `);
  for (const plan of defaultPlans) {
    insertPlan.run(plan);
  }

  const defaultConfig: Record<string, string> = {
    site_name: "AMI'S AI",
    welcome_message: "Hello! Welcome to Ami's AI. What would you like to explore today?",
    default_model: 'gemini-4-hydrogen',
    thinking_level: 'MEDIUM',
    guest_daily_limit: '50',
    max_upload_mb: '10',
    allow_registration: 'true',
    maintenance_mode: 'false',
    payment_gateway_configured: 'false',
    payment_currency: '',
    payment_purpose: '',
    payment_notice: 'Paid plans are paused until the owner explicitly configures currency, payment purpose, and billing provider.',
  };

  const insertConfig = db.prepare(`
    INSERT OR IGNORE INTO platform_config (key, value) VALUES (?, ?)
  `);
  for (const [k, v] of Object.entries(defaultConfig)) {
    insertConfig.run(k, v);
  }
}

export function getPlatformConfig(): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM platform_config').all() as Array<{ key: string; value: string }>;
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }
  return map;
}

export function setPlatformConfigValue(key: string, value: string) {
  db.prepare(`
    INSERT INTO platform_config (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, value);
}

export function logPlatformError(source: string, message: string, details = '', userId: string | null = null) {
  try {
    db.prepare(`
      INSERT INTO error_logs (id, source, message, details, user_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), source, message.slice(0, 500), details.slice(0, 2000), userId, new Date().toISOString());
  } catch {
    // Avoid recursive error loops
  }
}
