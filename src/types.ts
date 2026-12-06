export interface User {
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

export interface UserSettings {
  theme: 'light' | 'dark';
  defaultPersonalityId: string;
  customPersonalityPrompt: string;
  voiceName: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  voiceSpeed: number;
  voiceVolume: number;
  autoSpeakVoice: boolean;
  language: string;
  streamResponses: boolean;
  enterToSend: boolean;
  saveHistory: boolean;
  notificationsEnabled: boolean;
  soundEnabled: boolean;
  soundVolume: number;
}

export interface Personality {
  id: string;
  name: string;
  tagline: string;
  description: string;
  voice_style_hint: string;
  system_prompt?: string;
  is_enabled: number;
  sort_order: number;
}

export interface ToolItem {
  id: string;
  name: string;
  description: string;
  category: string;
  input_placeholder: string;
  system_prompt?: string;
  is_enabled: number;
  usage_count: number;
  sort_order: number;
}

export type ImageAction = 'generate' | 'regenerate' | 'variation' | 'edit';

export interface UploadedAttachment {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'image' | 'pdf' | 'text' | 'document' | 'audio' | 'file';
  url: string;
  previewSnippet?: string;
  generated?: boolean;
  imagePrompt?: string;
  aspectRatio?: string;
  model?: string;
  sourceAttachmentId?: string;
}

export interface LinkPreviewData {
  url: string;
  finalUrl: string;
  domain: string;
  title: string;
  description: string;
  image: string | null;
  favicon: string | null;
  siteName: string;
  type: string;
  platforms: {
    whatsapp: { title: string; subtitle: string; domain: string; image: string | null };
    telegram: { siteName: string; title: string; description: string; image: string | null };
    facebook: { domain: string; title: string; description: string; image: string | null };
  };
}

export interface Message {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  attachments: UploadedAttachment[];
  audio_upload_id?: string | null;
  audio_duration_sec?: number | null;
  linkPreviews: LinkPreviewData[];
  personality_id: string;
  model?: string;
  created_at: string;
}

export interface Conversation {
  id: string;
  title: string;
  personality_id: string;
  custom_personality_prompt: string;
  is_pinned: number;
  folder: string;
  share_token?: string | null;
  is_shared: number;
  last_message?: string | null;
  message_count?: number;
  created_at: string;
  updated_at: string;
}

export interface UsageInfo {
  planId: string;
  planName: string;
  usedToday: number;
  dailyLimit: number;
  maxFileSizeMb: number;
  totalMessages: number;
  totalTokensEstimate: number;
}

export interface PricingPlan {
  id: string;
  name: string;
  target_audience: string;
  description: string;
  price_amount: number;
  currency: string;
  purpose: string;
  billing_cycle: string;
  daily_message_limit: number;
  max_file_size_mb: number;
  features: string[];
  is_active: boolean;
  is_purchasable: boolean;
}

export interface PlatformStatus {
  aiConfigured: boolean;
  siteName: string;
  welcomeMessage: string;
  defaultModel: string;
  hasAdmin: boolean;
  adminPasscodeConfigured: boolean;
  allowRegistration: boolean;
  maintenanceMode: boolean;
  paymentGatewayConfigured: boolean;
  paymentNotice: string;
}
