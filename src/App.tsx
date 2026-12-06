import {
  AlertCircle,
  ArrowUp,
  Briefcase,
  Check,
  Copy,
  Download,
  Eye,
  FileText,
  Flame,
  GraduationCap,
  Heart,
  ImagePlus,
  Laugh,
  Layers,
  Menu,
  Mic,
  Moon,
  Pause,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Share2,
  Smile,
  Sparkles,
  Square,
  Sun,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import heroAiImg from './assets/images/ami_colourful_hero_1796466503501.jpg';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AmiLogo } from './components/AmiLogo.tsx';
import { BillingView } from './components/BillingView.tsx';
import { EmojiPicker } from './components/EmojiPicker.tsx';
import { ImageLightbox } from './components/ImageLightbox.tsx';
import { LinkPreviewCard } from './components/LinkPreviewCard.tsx';
import { MarkdownRenderer } from './components/MarkdownRenderer.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { Sidebar, type WorkspaceView } from './components/Sidebar.tsx';
import { ToolsStudio } from './components/ToolsStudio.tsx';
import { VoiceConversationModal } from './components/VoiceConversationModal.tsx';
import { VoiceRecorder } from './components/VoiceRecorder.tsx';
import { apiJson, getSessionToken, getWorkspaceId, streamSse } from './lib/api.ts';
import { bindGlobalButtonPopSounds, playInteractionSound, setSoundPreferences } from './lib/sounds.ts';
import type {
  Conversation,
  ImageAction,
  Message,
  Personality,
  PlatformStatus,
  ToolItem,
  UploadedAttachment,
  UsageInfo,
  User,
  UserSettings,
} from './types.ts';

const DEFAULT_SETTINGS: UserSettings = {
  theme: 'light',
  defaultPersonalityId: 'savage',
  customPersonalityPrompt: '',
  voiceName: 'Kore',
  voiceSpeed: 1.0,
  voiceVolume: 1.0,
  autoSpeakVoice: true,
  language: 'en',
  streamResponses: true,
  enterToSend: true,
  saveHistory: true,
  notificationsEnabled: true,
  soundEnabled: true,
  soundVolume: 0.45,
};

const FALLBACK_PERSONALITIES: Personality[] = [
  {
    id: 'friendly',
    name: 'Friendly AI',
    tagline: 'Warm, kind & supportive',
    description: 'Warm, kind, supportive, welcoming and conversational.',
    voice_style_hint: 'Warm, friendly, cheerful, and encouraging',
    is_enabled: 1,
    sort_order: 1,
  },
  {
    id: 'funny',
    name: 'Funny AI',
    tagline: 'Playful wit & clever jokes',
    description: 'Very humorous, playful, witty and entertaining with natural jokes.',
    voice_style_hint: 'Upbeat, playful, comedic, and expressive',
    is_enabled: 1,
    sort_order: 2,
  },
  {
    id: 'savage',
    name: 'Toxic Savage AI',
    tagline: 'Bold & cheeky comebacks',
    description: 'Bold, sarcastic, cheeky and full of playful comebacks while staying helpful.',
    voice_style_hint: 'Playfully dramatic, deadpan, witty, and teasing',
    is_enabled: 1,
    sort_order: 3,
  },
  {
    id: 'professional',
    name: 'Professional AI',
    tagline: 'Polished & straight to the point',
    description: 'Intelligent, polished, respectful and straight to the point.',
    voice_style_hint: 'Articulate, poised, formal executive tone',
    is_enabled: 1,
    sort_order: 4,
  },
  {
    id: 'study',
    name: 'Study Mode',
    tagline: 'Patient tutor & step-by-step help',
    description: 'Patient teacher who explains difficult topics simply with examples.',
    voice_style_hint: 'Warm, patient, clear, and encouraging teacher tone',
    is_enabled: 1,
    sort_order: 5,
  },
  {
    id: 'serious',
    name: 'Serious AI',
    tagline: 'Direct, focused & zero fluff',
    description: 'Cuts straight to the facts with disciplined precision and analytical rigor.',
    voice_style_hint: 'Calm, measured, authoritative, and concise',
    is_enabled: 1,
    sort_order: 6,
  },
  {
    id: 'creative',
    name: 'Creative AI',
    tagline: 'Imaginative & expressive',
    description: 'Imaginative, expressive, and inventive—turns ideas into vivid stories and concepts.',
    voice_style_hint: 'Inspiring, imaginative, warm, and expressive',
    is_enabled: 1,
    sort_order: 7,
  },
  {
    id: 'sarcastic',
    name: 'Sarcastic AI',
    tagline: 'Dry wit & clever irony',
    description: 'Delivers clever ironic remarks and dry sarcasm alongside smart answers.',
    voice_style_hint: 'Dry, deadpan, ironic, and clever',
    is_enabled: 1,
    sort_order: 8,
  },
  {
    id: 'custom',
    name: 'Custom Personality',
    tagline: 'Your rules, your style',
    description: 'Define your own custom persona, tone, vocabulary, and instructions.',
    voice_style_hint: 'Natural, expressive, and adaptive',
    is_enabled: 1,
    sort_order: 9,
  },
];

const FEATURED_PERSONALITY_IDS = ['friendly', 'funny', 'savage', 'professional', 'study'] as const;

function getPersonalityIcon(id: string) {
  switch (id) {
    case 'friendly':
      return <Heart className="w-4 h-4" />;
    case 'funny':
      return <Laugh className="w-4 h-4" />;
    case 'savage':
      return <Flame className="w-4 h-4" />;
    case 'professional':
      return <Briefcase className="w-4 h-4" />;
    case 'study':
      return <GraduationCap className="w-4 h-4" />;
    default:
      return <Sparkles className="w-4 h-4" />;
  }
}

function getPersonalityTheme(id: string) {
  switch (id) {
    case 'friendly':
      return {
        card: 'border-sky-200/90 bg-gradient-to-br from-sky-50/90 via-cyan-50/60 to-teal-50/80 hover:border-sky-300 dark:border-sky-800/70 dark:from-sky-950/40 dark:to-teal-950/30',
        activeCard:
          'border-sky-500 bg-gradient-to-br from-sky-100 via-cyan-50 to-teal-100/90 text-sky-900 dark:from-sky-900/60 dark:to-teal-900/50 dark:text-sky-100 shadow-sm ring-1 ring-sky-300/70',
        iconIdle: 'bg-sky-100 text-sky-600 dark:bg-sky-900/50 dark:text-sky-300',
        iconActive: 'bg-gradient-to-br from-sky-500 to-teal-400 text-white shadow-xs',
        label: 'text-sky-700 dark:text-sky-300',
      };
    case 'funny':
      return {
        card: 'border-pink-200/90 bg-gradient-to-br from-pink-50/90 via-rose-50/60 to-fuchsia-50/70 hover:border-pink-300 dark:border-pink-800/70 dark:from-pink-950/40 dark:to-rose-950/30',
        activeCard:
          'border-pink-500 bg-gradient-to-br from-pink-100 via-rose-50 to-fuchsia-100/80 text-pink-900 dark:from-pink-900/60 dark:to-rose-900/50 dark:text-pink-100 shadow-sm ring-1 ring-pink-300/70',
        iconIdle: 'bg-pink-100 text-pink-600 dark:bg-pink-900/50 dark:text-pink-300',
        iconActive: 'bg-gradient-to-br from-pink-500 to-rose-400 text-white shadow-xs',
        label: 'text-pink-700 dark:text-pink-300',
      };
    case 'savage':
      return {
        card: 'border-violet-200/90 bg-gradient-to-br from-violet-50/90 via-purple-50/60 to-pink-50/70 hover:border-violet-300 dark:border-violet-800/70 dark:from-violet-950/40 dark:to-fuchsia-950/30',
        activeCard:
          'border-violet-500 bg-gradient-to-br from-violet-100 via-purple-50 to-fuchsia-100/80 text-violet-950 dark:from-violet-900/60 dark:to-fuchsia-900/50 dark:text-violet-100 shadow-sm ring-1 ring-violet-300/70',
        iconIdle: 'bg-violet-100 text-violet-600 dark:bg-violet-900/50 dark:text-violet-300',
        iconActive: 'bg-gradient-to-br from-violet-600 to-pink-500 text-white shadow-xs',
        label: 'text-violet-700 dark:text-violet-300',
      };
    case 'professional':
      return {
        card: 'border-teal-200/90 bg-gradient-to-br from-teal-50/90 via-cyan-50/60 to-sky-50/80 hover:border-teal-300 dark:border-teal-800/70 dark:from-teal-950/40 dark:to-sky-950/30',
        activeCard:
          'border-teal-500 bg-gradient-to-br from-teal-100 via-cyan-50 to-sky-100/90 text-teal-950 dark:from-teal-900/60 dark:to-sky-900/50 dark:text-teal-100 shadow-sm ring-1 ring-teal-300/70',
        iconIdle: 'bg-teal-100 text-teal-600 dark:bg-teal-900/50 dark:text-teal-300',
        iconActive: 'bg-gradient-to-br from-teal-500 to-sky-600 text-white shadow-xs',
        label: 'text-teal-700 dark:text-teal-300',
      };
    case 'study':
      return {
        card: 'border-indigo-200/90 bg-gradient-to-br from-indigo-50/90 via-violet-50/60 to-sky-50/70 hover:border-indigo-300 dark:border-indigo-800/70 dark:from-indigo-950/40 dark:to-purple-950/30',
        activeCard:
          'border-indigo-500 bg-gradient-to-br from-indigo-100 via-violet-50 to-sky-100/80 text-indigo-950 dark:from-indigo-900/60 dark:to-purple-900/50 dark:text-indigo-100 shadow-sm ring-1 ring-indigo-300/70',
        iconIdle: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-900/50 dark:text-indigo-300',
        iconActive: 'bg-gradient-to-br from-indigo-500 to-violet-500 text-white shadow-xs',
        label: 'text-indigo-700 dark:text-indigo-300',
      };
    default:
      return {
        card: 'border-sky-200/90 bg-gradient-to-br from-sky-50/80 via-violet-50/50 to-pink-50/80 hover:border-sky-300 dark:border-slate-800 dark:from-slate-900 dark:to-slate-900',
        activeCard:
          'border-sky-500 bg-gradient-to-br from-sky-100 via-violet-50 to-pink-100 text-sky-950 dark:from-sky-900/50 dark:to-violet-900/50 dark:text-white shadow-sm ring-1 ring-sky-300/70',
        iconIdle: 'bg-sky-100 text-sky-600 dark:bg-slate-800 dark:text-sky-300',
        iconActive: 'bg-gradient-to-br from-sky-500 via-violet-500 to-pink-500 text-white shadow-xs',
        label: 'text-sky-700 dark:text-sky-300',
      };
  }
}

const SUGGESTIONS_BY_PERSONALITY: Record<string, string[]> = {
  friendly: [
    'Create a beautiful picture of pink roses in a sunlit garden',
    'Explain how neural networks learn using a simple everyday analogy',
    'Generate a colorful luxury phone wallpaper with ocean waves and sunset light',
    'Help me plan a productive and joyful weekend routine',
  ],
  savage: [
    'Roast my habit of opening 47 browser tabs and never closing them',
    'Create a dramatic cartoon illustration of a coffee-addicted cat ruling an office',
    'Critique my excuse for procrastinating on my biggest goal today',
    'Tell me the harsh truth about chasing perfectionism',
  ],
  funny: [
    'Create a funny cartoon illustration of a cat wearing sunglasses as a DJ',
    'Explain cryptocurrency like a confused medieval merchant',
    'Design a colorful birthday flyer with balloons and confetti',
    'Describe Monday mornings as a nature documentary',
  ],
  serious: [
    'Outline a 90-day strategic roadmap for launching a B2B software product',
    'Compare SQLite, PostgreSQL, and Redis for high-throughput read workloads',
    'Generate a clean modern minimalist architectural exterior photo',
    'Create a strict risk-assessment checklist for production deployments',
  ],
  professional: [
    'Draft an executive summary for a quarterly product growth review',
    'Design a clean minimalist logo concept for a modern wellness brand',
    'Write a diplomatic email declining a scope expansion without losing goodwill',
    'Provide a framework for evaluating vendor SLAs and security compliance',
  ],
  creative: [
    'Create a dreamy anime illustration of a starry floating library',
    'Invent an original sci-fi short story set inside an underwater city',
    'Generate a realistic sunset landscape over turquoise alpine mountains',
    'Design a bold fashion runway outfit inspired by lavender and ocean glass',
  ],
  sarcastic: [
    'Congratulate me on scheduling another meeting that could have been an email',
    'Create an illustration of someone drowning in unread Slack notifications',
    'Give me an enthusiastic review of waiting on hold for customer support',
    'Translate corporate buzzwords like "synergize bandwidth" into plain English',
  ],
  study: [
    'Solve 3x + 7 = 22 step by step and explain each rule',
    'Teach me cellular respiration with a clear breakdown',
    'Help me structure an argumentative English essay with strong thesis tips',
    'Quiz me with 3 practice multiple-choice questions on Newton’s laws',
  ],
  custom: [
    'Introduce yourself using the custom personality I configured',
    'Create an artwork matching my custom personality vibe',
    'Help me solve a tricky problem in your custom communication style',
    'Write a short pitch following my exact tone instructions',
  ],
};

const WELCOME_GREETINGS: Record<string, string> = {
  savage: "Oh, look who's here! 😂 What are we getting into today?",
  friendly: "Hey! 💜 It's lovely to have you here. How can I help?",
  funny: "Well, well, well! 😂 What adventure are we starting today?",
  professional: "Welcome to AMI'S AI. How may I assist you today?",
  serious: "Welcome. I'm ready to help. What would you like to discuss?",
  creative: "Hey, creative mind! ✨ What amazing idea are we exploring today?",
  sarcastic: "Oh, fantastic—another brilliant conversation awaits. What are we tackling today?",
  study: "Hey scholar! 📚 Ready to break down any subject, homework question, or exam topic step by step. What are we studying today?",
};

function getPersonalityGreeting(personalityId: string, customPrompt: string): string {
  if (personalityId === 'custom') {
    const cleaned = customPrompt.trim().replace(/\s+/g, ' ');
    if (cleaned) {
      const preview = cleaned.length > 70 ? `${cleaned.slice(0, 70)}...` : cleaned;
      return `Custom mode active ("${preview}") — I'm tuned into your style. What would you like to explore today?`;
    }
    return 'Your Custom AI style is ready! Describe how you want me to talk below, or start chatting right away.';
  }
  return WELCOME_GREETINGS[personalityId] || WELCOME_GREETINGS.friendly;
}

function formatMessageTime(isoString?: string): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function containsUrl(value: string): boolean {
  return /(?:https?:\/\/|ftp:\/\/|www\.)\S+/i.test(value);
}

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeView, setActiveView] = useState<WorkspaceView>('chat');
  const [inChatSession, setInChatSession] = useState(false);

  const [status, setStatus] = useState<PlatformStatus | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [hasAdmin, setHasAdmin] = useState(false);
  const [adminPasscodeConfigured, setAdminPasscodeConfigured] = useState(false);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);

  const [personalities, setPersonalities] = useState<Personality[]>(FALLBACK_PERSONALITIES);
  const [tools, setTools] = useState<ToolItem[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [folderFilter, setFolderFilter] = useState('All');

  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [activePersonalityId, setActivePersonalityId] = useState('savage');
  const [customPersonalityPrompt, setCustomPersonalityPrompt] = useState('');
  const [showCustomEditor, setShowCustomEditor] = useState(false);

  // Composer state
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [showRecorder, setShowRecorder] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [imageStatusText, setImageStatusText] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);

  // Message editing, image actions & audio playback
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgText, setEditingMsgText] = useState('');
  const [inlineEditAttId, setInlineEditAttId] = useState<string | null>(null);
  const [inlineEditPrompt, setInlineEditPrompt] = useState('');
  const [lightboxImage, setLightboxImage] = useState<UploadedAttachment | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [ttsStatus, setTtsStatus] = useState<'idle' | 'loading' | 'playing' | 'paused'>('idle');
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsAudioUrlRef = useRef<string | null>(null);
  const ttsUsingWebSpeechRef = useRef(false);

  // Modals
  const [settingsModal, setSettingsModal] = useState<{
    open: boolean;
    tab: 'appearance' | 'personality' | 'voice' | 'chat' | 'privacy' | 'account';
  }>({ open: false, tab: 'appearance' });
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showSoundPopover, setShowSoundPopover] = useState(false);
  const soundPopoverRef = useRef<HTMLDivElement | null>(null);
  const [shareModal, setShareModal] = useState<{ open: boolean; url: string; title: string }>({
    open: false,
    url: '',
    title: '',
  });
  const [toast, setToast] = useState<string | null>(null);

  // Shared read-only mode (?share=token)
  const [sharedView, setSharedView] = useState<{
    conversation: { title: string; personality_id: string; created_at: string };
    messages: Message[];
  } | null>(null);
  const [sharedError, setSharedError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const creatingConvPromiseRef = useRef<Promise<string> | null>(null);
  const initializedPersonalityRef = useRef(false);
  const activeConversationIdRef = useRef<string | null>(activeConversationId);
  activeConversationIdRef.current = activeConversationId;
  const activePersonalityIdRef = useRef<string>(activePersonalityId);
  activePersonalityIdRef.current = activePersonalityId;
  const customPersonalityPromptRef = useRef<string>(customPersonalityPrompt);
  customPersonalityPromptRef.current = customPersonalityPrompt;
  const sendingLockRef = useRef(false);
  const searchRequestIdRef = useRef(0);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [lastFailedSend, setLastFailedSend] = useState<{
    conversationId: string | null;
    userMessageId: string;
    message: string;
    attachments?: UploadedAttachment[];
    audioUploadId?: string | null;
    audioDurationSec?: number | null;
  } | null>(null);

  const showToast = useCallback(
    (msg: string) => {
      if (!settings.notificationsEnabled) return;
      setToast(msg);
      setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 3200);
    },
    [settings.notificationsEnabled]
  );

  // Apply light/dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

  // Collapse sidebar by default on mobile screens
  useEffect(() => {
    if (window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  }, []);

  // Sync relaxing pop sound preferences and attach global soft button-click pop listener
  useEffect(() => {
    setSoundPreferences(settings.soundEnabled ?? true, settings.soundVolume ?? 0.45);
  }, [settings.soundEnabled, settings.soundVolume]);

  useEffect(() => {
    return bindGlobalButtonPopSounds();
  }, []);

  useEffect(() => {
    if (!showSoundPopover) return;
    const onClickOutside = (e: MouseEvent) => {
      if (soundPopoverRef.current && !soundPopoverRef.current.contains(e.target as Node)) {
        setShowSoundPopover(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, [showSoundPopover]);

  const loadBootstrap = useCallback(async () => {
    try {
      const [statusRes, meRes, persRes, toolsRes] = await Promise.all([
        apiJson<PlatformStatus>('/api/status'),
        apiJson<{
          user: User | null;
          usage: UsageInfo;
          settings: UserSettings;
          hasAdmin: boolean;
          adminPasscodeConfigured: boolean;
        }>('/api/auth/me'),
        apiJson<{ personalities: Personality[] }>('/api/personalities'),
        apiJson<{ tools: ToolItem[] }>('/api/tools'),
      ]);
      setStatus(statusRes);
      setUser(meRes.user);
      setSettings(meRes.settings);
      setHasAdmin(meRes.hasAdmin);
      setAdminPasscodeConfigured(meRes.adminPasscodeConfigured);
      if (Array.isArray(persRes.personalities) && persRes.personalities.length > 0) {
        const merged = [...persRes.personalities];
        for (const fallback of FALLBACK_PERSONALITIES) {
          if (!merged.some((p) => p.id === fallback.id)) {
            merged.push(fallback);
          }
        }
        setPersonalities(merged);
      }
      setTools(Array.isArray(toolsRes.tools) ? toolsRes.tools : []);
      if (!initializedPersonalityRef.current) {
        initializedPersonalityRef.current = true;
        const initPers = meRes.settings?.defaultPersonalityId || 'savage';
        const initCustom = meRes.settings?.customPersonalityPrompt || '';
        activePersonalityIdRef.current = initPers;
        customPersonalityPromptRef.current = initCustom;
        setActivePersonalityId(initPers);
        setCustomPersonalityPrompt(initCustom);
      }
    } catch {
      // Initial load error handled cleanly with fallback personalities
    }
  }, []);

  const loadConversations = useCallback(async () => {
    const reqId = ++searchRequestIdRef.current;
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (folderFilter !== 'All') params.set('folder', folderFilter);
      const res = await apiJson<{ conversations?: Conversation[] }>(
        `/api/conversations?${params.toString()}`
      );
      if (reqId === searchRequestIdRef.current && Array.isArray(res.conversations)) {
        setConversations(res.conversations);
      }
    } catch {
      // Ignore transient error
    }
  }, [searchQuery, folderFilter]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const shareToken = params.get('share');
    if (shareToken) {
      apiJson<{
        conversation: { title: string; personality_id: string; created_at: string };
        messages: Message[];
      }>(`/api/share/${encodeURIComponent(shareToken)}`)
        .then((data) => setSharedView(data))
        .catch((err) => setSharedError(err instanceof Error ? err.message : 'Shared link unavailable.'));
    }
    loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations, user]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText]);

  const activePersonality = useMemo(
    () =>
      personalities.find((p) => p.id === activePersonalityId) ||
      personalities[0] || {
        id: 'savage',
        name: 'Toxic Savage AI',
        tagline: 'Witty, sarcastic, funny & playfully savage',
        description: '',
        voice_style_hint: 'Playfully dramatic, deadpan, witty, and teasing',
        is_enabled: 1,
        sort_order: 2,
      },
    [personalities, activePersonalityId]
  );

  const handleUpdateSettings = async (partial: Partial<UserSettings>) => {
    const merged = { ...settings, ...partial };
    setSettings(merged);
    if (
      typeof partial.defaultPersonalityId === 'string' &&
      messages.length === 0
    ) {
      activePersonalityIdRef.current = partial.defaultPersonalityId;
      setActivePersonalityId(partial.defaultPersonalityId);
      setShowCustomEditor(partial.defaultPersonalityId === 'custom');
      if (activeConversationIdRef.current) {
        apiJson(`/api/conversations/${activeConversationIdRef.current}`, {
          method: 'PATCH',
          body: JSON.stringify({
            personalityId: partial.defaultPersonalityId,
            customPersonalityPrompt: customPersonalityPromptRef.current,
          }),
        }).catch(() => {});
      }
    }
    if (typeof partial.customPersonalityPrompt === 'string') {
      customPersonalityPromptRef.current = partial.customPersonalityPrompt;
      setCustomPersonalityPrompt(partial.customPersonalityPrompt);
    }
    try {
      const res = await apiJson<{ settings: UserSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(partial),
      });
      if (res?.settings) {
        setSettings(res.settings);
      }
    } catch {
      // Keep optimistic state if offline
    }
  };

  const stopSpeechPlayback = useCallback(() => {
    if (ttsAudioRef.current) {
      ttsAudioRef.current.pause();
      ttsAudioRef.current.src = '';
      ttsAudioRef.current = null;
    }
    if (ttsAudioUrlRef.current) {
      URL.revokeObjectURL(ttsAudioUrlRef.current);
      ttsAudioUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    ttsUsingWebSpeechRef.current = false;
    setSpeakingMsgId(null);
    setTtsStatus('idle');
  }, []);

  const handleSelectConversation = async (id: string) => {
    stopSpeechPlayback();
    setActiveView('chat');
    setInChatSession(true);
    setChatError(null);
    setEditingMsgId(null);
    try {
      const data = await apiJson<{ conversation?: Conversation; messages?: Message[] }>(
        `/api/conversations/${id}`
      );
      if (!data?.conversation?.id) {
        throw new Error('Could not open conversation. The server returned an incomplete conversation record.');
      }
      const nextPers = data.conversation.personality_id || settings.defaultPersonalityId || 'savage';
      const nextCustom = data.conversation.custom_personality_prompt || settings.customPersonalityPrompt || '';
      activeConversationIdRef.current = data.conversation.id;
      activePersonalityIdRef.current = nextPers;
      customPersonalityPromptRef.current = nextCustom;
      setActiveConversationId(data.conversation.id);
      setMessages(Array.isArray(data.messages) ? data.messages : []);
      setActivePersonalityId(nextPers);
      setCustomPersonalityPrompt(nextCustom);
      setShowCustomEditor(nextPers === 'custom');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not open conversation.';
      if (msg.toLowerCase().includes('not found') || msg.toLowerCase().includes('could not be found')) {
        setActiveConversationId((prev) => {
          const next = prev === id ? null : prev;
          activeConversationIdRef.current = next;
          return next;
        });
        setConversations((prev) => prev.filter((c) => c.id !== id));
      }
      setChatError(msg);
      showToast(msg);
    }
  };

  const createFreshConversation = useCallback(
    async (titleHint?: string, personalityOverride?: string) => {
      if (creatingConvPromiseRef.current) {
        return creatingConvPromiseRef.current;
      }
      const chosenPersonality =
        personalityOverride || activePersonalityIdRef.current || settings.defaultPersonalityId || 'savage';
      const cleanTitle =
        (titleHint || 'New Conversation').trim().replace(/\s+/g, ' ').slice(0, 52) || 'New Conversation';

      const promise = (async () => {
        const res = await apiJson<{ conversation?: Conversation }>('/api/conversations', {
          method: 'POST',
          body: JSON.stringify({
            title: cleanTitle,
            personalityId: chosenPersonality,
            customPersonalityPrompt: customPersonalityPromptRef.current,
            folder: folderFilter !== 'All' ? folderFilter : 'General',
          }),
        });
        const conv = res?.conversation;
        if (!conv || typeof conv.id !== 'string' || !conv.id.trim()) {
          throw new Error('Could not create a new conversation ID. Please check your connection and try again.');
        }
        activeConversationIdRef.current = conv.id;
        setActiveConversationId(conv.id);
        setConversations((prev) => [conv, ...prev.filter((c) => c.id !== conv.id)]);
        return conv.id;
      })();

      creatingConvPromiseRef.current = promise;
      try {
        return await promise;
      } finally {
        if (creatingConvPromiseRef.current === promise) {
          creatingConvPromiseRef.current = null;
        }
      }
    },
    [folderFilter, settings.defaultPersonalityId]
  );

  const handleGoHome = () => {
    abortControllerRef.current?.abort();
    stopSpeechPlayback();
    sendingLockRef.current = false;
    setIsStreaming(false);
    setStreamingText('');
    setVoiceModalOpen(false);
    setShowRecorder(false);
    activeConversationIdRef.current = null;
    setActiveConversationId(null);
    setMessages([]);
    setAttachments([]);
    setChatError(null);
    setLastFailedSend(null);
    setInChatSession(false);
    setActiveView('chat');
  };

  const handleStartChatting = () => {
    setActiveView('chat');
    setInChatSession(true);
    window.requestAnimationFrame(() => {
      composerTextareaRef.current?.focus();
    });
  };

  const handleNewChat = async () => {
    abortControllerRef.current?.abort();
    stopSpeechPlayback();
    sendingLockRef.current = false;
    setIsStreaming(false);
    setStreamingText('');
    activeConversationIdRef.current = null;
    setActiveConversationId(null);
    setMessages([]);
    setAttachments([]);
    setChatError(null);
    setLastFailedSend(null);
    setActiveView('chat');
    setInChatSession(true);
    window.requestAnimationFrame(() => {
      composerTextareaRef.current?.focus();
    });
    try {
      await createFreshConversation('New Conversation', activePersonalityIdRef.current);
    } catch {
      activeConversationIdRef.current = null;
      setActiveConversationId(null);
    }
  };

  const handlePersonalitySelect = async (id: string) => {
    initializedPersonalityRef.current = true;
    activePersonalityIdRef.current = id;
    setActivePersonalityId(id);
    setShowCustomEditor(id === 'custom');

    let targetConvId = activeConversationIdRef.current;
    if (!targetConvId && creatingConvPromiseRef.current) {
      try {
        targetConvId = await creatingConvPromiseRef.current;
      } catch {
        targetConvId = null;
      }
    }

    if (targetConvId) {
      setConversations((prev) =>
        prev.map((c) => (c.id === targetConvId ? { ...c, personality_id: id } : c))
      );
      try {
        await apiJson(`/api/conversations/${targetConvId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            personalityId: id,
            customPersonalityPrompt: customPersonalityPromptRef.current,
          }),
        });
        loadConversations();
      } catch {
        // Active ref is already updated so the next chat request still sends this personality
      }
    }
  };

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingFile(true);
    setChatError(null);
    try {
      for (const file of Array.from(files)) {
        const form = new FormData();
        form.append('file', file);
        const res = await apiJson<{ upload: UploadedAttachment }>('/api/uploads', {
          method: 'POST',
          body: form,
        });
        setAttachments((prev) => [...prev, res.upload]);
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveAttachment = async (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
    await apiJson(`/api/uploads/${id}`, { method: 'DELETE' }).catch(() => {});
  };

  const executeChatStream = async (payload: {
    conversationId: string;
    userMessageId?: string;
    message: string;
    attachments?: UploadedAttachment[];
    audioUploadId?: string | null;
    audioDurationSec?: number | null;
    editMessageId?: string | null;
    regenerateFromMessageId?: string | null;
    imageAction?: ImageAction | null;
    sourceAttachmentId?: string | null;
  }): Promise<string> => {
    setIsStreaming(true);
    setStreamingText('');
    setImageStatusText(null);
    setChatError(null);
    setLastFailedSend(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;
    let resolvedConvId = payload.conversationId;
    let accumulatedReply = '';
    let generatedAttachment: UploadedAttachment | null = null;
    const clientMsgId = payload.userMessageId || crypto.randomUUID();
    const sentPersonalityId = activePersonalityIdRef.current;
    const sentCustomPrompt = customPersonalityPromptRef.current;

    try {
      await streamSse(
        '/api/chat/stream',
        {
          ...payload,
          userMessageId: clientMsgId,
          personalityId: sentPersonalityId,
          customPersonalityPrompt: sentCustomPrompt,
        },
        {
          signal: controller.signal,
          onEvent: (ev) => {
            if (ev.type === 'meta' && typeof ev.conversationId === 'string') {
              resolvedConvId = ev.conversationId;
              activeConversationIdRef.current = ev.conversationId;
              setActiveConversationId(ev.conversationId);
            } else if (ev.type === 'status' && typeof ev.message === 'string') {
              setImageStatusText(ev.message);
            } else if (ev.type === 'image' && ev.attachment) {
              generatedAttachment = ev.attachment as UploadedAttachment;
              if (typeof ev.caption === 'string') {
                accumulatedReply = ev.caption;
              }
              setImageStatusText(null);
            } else if (ev.type === 'chunk' && typeof ev.text === 'string') {
              accumulatedReply += ev.text;
              if (settings.streamResponses) {
                setStreamingText((prev) => prev + ev.text);
              }
            } else if (ev.type === 'done') {
              // Completion metadata handled cleanly after stream
            } else if (ev.type === 'error') {
              const errStr = String(ev.error || 'AI generation failed.');
              setChatError(errStr);
              setImageStatusText(null);
              if (!payload.editMessageId && !payload.regenerateFromMessageId && !payload.imageAction) {
                setLastFailedSend({
                  conversationId: resolvedConvId,
                  userMessageId: clientMsgId,
                  message: payload.message,
                  attachments: payload.attachments,
                  audioUploadId: payload.audioUploadId,
                  audioDurationSec: payload.audioDurationSec,
                });
              }
            }
          },
        }
      );

      if (resolvedConvId) {
        try {
          const refreshed = await apiJson<{ conversation?: Conversation; messages?: Message[] }>(
            `/api/conversations/${resolvedConvId}`
          );
          if (Array.isArray(refreshed?.messages) && refreshed.messages.length > 0) {
            setMessages(refreshed.messages);
          }
          if (
            refreshed?.conversation?.personality_id &&
            activePersonalityIdRef.current === sentPersonalityId
          ) {
            activePersonalityIdRef.current = refreshed.conversation.personality_id;
            setActivePersonalityId(refreshed.conversation.personality_id);
          }
        } catch {
          if (accumulatedReply.trim() || generatedAttachment) {
            setMessages((prev) => [
              ...prev,
              {
                id: `local_ai_${Date.now()}`,
                conversation_id: resolvedConvId,
                role: 'assistant',
                content: accumulatedReply || 'Here is your generated image.',
                attachments: generatedAttachment ? [generatedAttachment] : [],
                linkPreviews: [],
                personality_id: sentPersonalityId,
                created_at: new Date().toISOString(),
              },
            ]);
          }
        }
        loadConversations();
      }
      if ((accumulatedReply.trim() || generatedAttachment) && !controller.signal.aborted) {
        playInteractionSound('receive');
      }
      return accumulatedReply;
    } catch (err) {
      if (!controller.signal.aborted) {
        setChatError(err instanceof Error ? err.message : 'Failed to communicate with AMI\'S AI.');
        if (!payload.editMessageId && !payload.regenerateFromMessageId && !payload.imageAction) {
          setLastFailedSend({
            conversationId: resolvedConvId,
            userMessageId: clientMsgId,
            message: payload.message,
            attachments: payload.attachments,
            audioUploadId: payload.audioUploadId,
            audioDurationSec: payload.audioDurationSec,
          });
        }
      }
      return '';
    } finally {
      setIsStreaming(false);
      setStreamingText('');
      setImageStatusText(null);
    }
  };

  const handleSendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if ((!text && attachments.length === 0) || isStreaming || sendingLockRef.current) return;
    setActiveView('chat');
    setInChatSession(true);

    if (text && containsUrl(text)) {
      setChatError("Pasting or sending URLs is not allowed in AMI'S AI. Please remove any links and type your question directly.");
      return;
    }

    sendingLockRef.current = true;
    try {
      const currentAttachments = [...attachments];
      const userMessageId = crypto.randomUUID();
      const currentPersonalityId = activePersonalityIdRef.current;

      if (!overrideText) setInput('');
      setAttachments([]);
      setChatError(null);
      setLastFailedSend(null);

      const optimisticUserMsg: Message = {
        id: userMessageId,
        conversation_id: activeConversationIdRef.current || 'pending',
        role: 'user',
        content: text,
        attachments: currentAttachments,
        linkPreviews: [],
        personality_id: currentPersonalityId,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticUserMsg]);

      let convId = activeConversationIdRef.current;
      if (!convId && creatingConvPromiseRef.current) {
        try {
          convId = await creatingConvPromiseRef.current;
        } catch {
          convId = null;
        }
      }
      if (!convId) {
        try {
          convId = await createFreshConversation(text || 'New Conversation', currentPersonalityId);
        } catch (err) {
          setChatError(err instanceof Error ? err.message : 'Could not create conversation.');
          setLastFailedSend({
            conversationId: null,
            userMessageId,
            message: text,
            attachments: currentAttachments,
          });
          return;
        }
      }

      setMessages((prev) =>
        prev.map((m) => (m.id === userMessageId ? { ...m, conversation_id: convId! } : m))
      );

      await executeChatStream({
        conversationId: convId,
        userMessageId,
        message: text,
        attachments: currentAttachments,
      });
    } finally {
      sendingLockRef.current = false;
    }
  };

  const handleInsertEmoji = (emoji: string) => {
    const el = composerTextareaRef.current;
    if (!el) {
      setInput((prev) => `${prev}${emoji}`);
      return;
    }
    const start = el.selectionStart ?? input.length;
    const end = el.selectionEnd ?? input.length;
    const nextValue = `${input.slice(0, start)}${emoji}${input.slice(end)}`;
    setInput(nextValue);
    window.requestAnimationFrame(() => {
      el.focus();
      const cursor = start + emoji.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const handleSendAudioMessage = async ({
    upload,
    transcript,
    durationSec,
  }: {
    upload: UploadedAttachment;
    transcript: string;
    durationSec: number;
  }) => {
    if (isStreaming || sendingLockRef.current) return;
    sendingLockRef.current = true;
    try {
      setShowRecorder(false);
      const userMessageId = crypto.randomUUID();
      const currentPersonalityId = activePersonalityIdRef.current;
      const optimisticMsg: Message = {
        id: userMessageId,
        conversation_id: activeConversationIdRef.current || 'pending',
        role: 'user',
        content: transcript,
        attachments: [upload],
        audio_upload_id: upload.id,
        audio_duration_sec: durationSec,
        linkPreviews: [],
        personality_id: currentPersonalityId,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticMsg]);

      let convId = activeConversationIdRef.current;
      if (!convId && creatingConvPromiseRef.current) {
        try {
          convId = await creatingConvPromiseRef.current;
        } catch {
          convId = null;
        }
      }
      if (!convId) {
        try {
          convId = await createFreshConversation(transcript || 'Voice Message', currentPersonalityId);
        } catch (err) {
          setChatError(err instanceof Error ? err.message : 'Could not create conversation.');
          setLastFailedSend({
            conversationId: null,
            userMessageId,
            message: transcript,
            attachments: [upload],
            audioUploadId: upload.id,
            audioDurationSec: durationSec,
          });
          return;
        }
      }

      setMessages((prev) =>
        prev.map((m) => (m.id === userMessageId ? { ...m, conversation_id: convId! } : m))
      );

      await executeChatStream({
        conversationId: convId,
        userMessageId,
        message: transcript,
        attachments: [upload],
        audioUploadId: upload.id,
        audioDurationSec: durationSec,
      });
    } finally {
      sendingLockRef.current = false;
    }
  };

  const handleSendVoiceTurn = async (spokenText: string): Promise<string | null> => {
    const text = spokenText.trim();
    if (!text || isStreaming || sendingLockRef.current) return null;
    if (containsUrl(text)) {
      setChatError("Pasting or sending URLs is not allowed in AMI'S AI.");
      return null;
    }

    sendingLockRef.current = true;
    setActiveView('chat');
    setInChatSession(true);
    try {
      const userMessageId = crypto.randomUUID();
      const currentPersonalityId = activePersonalityIdRef.current;
      const optimisticMsg: Message = {
        id: userMessageId,
        conversation_id: activeConversationIdRef.current || 'pending',
        role: 'user',
        content: text,
        attachments: [],
        linkPreviews: [],
        personality_id: currentPersonalityId,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticMsg]);

      let convId = activeConversationIdRef.current;
      if (!convId && creatingConvPromiseRef.current) {
        try {
          convId = await creatingConvPromiseRef.current;
        } catch {
          convId = null;
        }
      }
      if (!convId) {
        convId = await createFreshConversation(text, currentPersonalityId);
      }

      setMessages((prev) =>
        prev.map((m) => (m.id === userMessageId ? { ...m, conversation_id: convId! } : m))
      );

      const reply = await executeChatStream({
        conversationId: convId,
        userMessageId,
        message: text,
      });
      return reply || null;
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Voice message failed.');
      return null;
    } finally {
      sendingLockRef.current = false;
    }
  };

  const handleEditMessageSubmit = async (msgId: string) => {
    if (!editingMsgText.trim() || isStreaming || !activeConversationId) return;
    const updatedText = editingMsgText.trim();
    if (containsUrl(updatedText)) {
      setChatError("Pasting or sending URLs is not allowed in AMI'S AI. Please remove any links and try again.");
      return;
    }
    setEditingMsgId(null);
    await executeChatStream({
      conversationId: activeConversationId,
      message: updatedText,
      editMessageId: msgId,
    });
  };

  const handleRegenerate = async (msgId: string) => {
    if (isStreaming || !activeConversationId) return;
    await executeChatStream({
      conversationId: activeConversationId,
      message: '',
      regenerateFromMessageId: msgId,
    });
  };

  const handleSaveImage = (att: UploadedAttachment) => {
    const downloadUrl = `${att.url}${att.url.includes('?') ? '&' : '?'}download=1`;
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = att.originalName || 'amis-ai-image.png';
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast('Saving image...');
  };

  const handleImageAction = async (
    att: UploadedAttachment,
    action: 'regenerate' | 'variation' | 'edit',
    editInstruction?: string
  ) => {
    if (isStreaming || sendingLockRef.current) return;
    let convId = activeConversationIdRef.current;
    if (!convId) {
      try {
        convId = await createFreshConversation(
          editInstruction || att.imagePrompt || 'Image Creation',
          activePersonalityIdRef.current
        );
      } catch (err) {
        setChatError(err instanceof Error ? err.message : 'Could not open conversation.');
        return;
      }
    }

    if (action === 'edit') {
      const instruction = (editInstruction || '').trim();
      if (!instruction) return;
      if (containsUrl(instruction)) {
        setChatError("Pasting or sending URLs is not allowed in AMI'S AI.");
        return;
      }
      setInlineEditAttId(null);
      setInlineEditPrompt('');
      const userMessageId = crypto.randomUUID();
      setMessages((prev) => [
        ...prev,
        {
          id: userMessageId,
          conversation_id: convId!,
          role: 'user',
          content: instruction,
          attachments: [],
          linkPreviews: [],
          personality_id: activePersonalityIdRef.current,
          created_at: new Date().toISOString(),
        },
      ]);
      await executeChatStream({
        conversationId: convId,
        userMessageId,
        message: instruction,
        imageAction: 'edit',
        sourceAttachmentId: att.id,
      });
      return;
    }

    if (action === 'variation') {
      await executeChatStream({
        conversationId: convId,
        message: '',
        imageAction: 'variation',
        sourceAttachmentId: att.id,
      });
      return;
    }

    // Regenerate
    await executeChatStream({
      conversationId: convId,
      message: att.imagePrompt || 'Create a high quality artwork',
      imageAction: 'regenerate',
      sourceAttachmentId: att.sourceAttachmentId || null,
    });
  };

  const handleNewImagePrompt = () => {
    setActiveView('chat');
    setInChatSession(true);
    setInlineEditAttId(null);
    if (!input.trim()) {
      setInput('Create a picture of ');
    }
    window.requestAnimationFrame(() => {
      composerTextareaRef.current?.focus();
    });
  };

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
    setImageStatusText(null);
  };

  const handleCopyMessage = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedMsgId(id);
    setTimeout(() => setCopiedMsgId((prev) => (prev === id ? null : prev)), 1800);
  };

  const handleSpeakMessage = async (msg: Message) => {
    if (speakingMsgId === msg.id) {
      stopSpeechPlayback();
      return;
    }
    stopSpeechPlayback();
    setSpeakingMsgId(msg.id);
    setTtsStatus('loading');

    try {
      const token = getSessionToken();
      const res = await fetch('/api/audio/tts', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          'X-AMI-Workspace': getWorkspaceId(),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          text: msg.content,
          voiceName: settings.voiceName,
          personalityId: msg.personality_id || activePersonalityIdRef.current,
        }),
      });
      const ttsContentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ttsContentType.includes('audio')) throw new Error('TTS unavailable');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      ttsAudioUrlRef.current = url;
      const audio = new Audio(url);
      audio.playbackRate = settings.voiceSpeed;
      audio.volume = settings.voiceVolume;
      ttsAudioRef.current = audio;
      audio.onended = () => {
        stopSpeechPlayback();
      };
      audio.onerror = () => {
        stopSpeechPlayback();
      };
      await audio.play();
      setTtsStatus('playing');
    } catch {
      if ('speechSynthesis' in window) {
        ttsUsingWebSpeechRef.current = true;
        const utter = new SpeechSynthesisUtterance(msg.content.replace(/[*_`#]/g, ''));
        utter.rate = settings.voiceSpeed;
        utter.volume = settings.voiceVolume;
        utter.onend = () => stopSpeechPlayback();
        utter.onerror = () => stopSpeechPlayback();
        window.speechSynthesis.speak(utter);
        setTtsStatus('playing');
      } else {
        stopSpeechPlayback();
        showToast('Audio playback is unavailable right now.');
      }
    }
  };

  const handleTogglePauseResumeSpeech = () => {
    if (!speakingMsgId) return;
    if (ttsUsingWebSpeechRef.current && 'speechSynthesis' in window) {
      if (ttsStatus === 'playing') {
        window.speechSynthesis.pause();
        setTtsStatus('paused');
      } else if (ttsStatus === 'paused') {
        window.speechSynthesis.resume();
        setTtsStatus('playing');
      }
      return;
    }
    const audio = ttsAudioRef.current;
    if (!audio) return;
    if (ttsStatus === 'playing') {
      audio.pause();
      setTtsStatus('paused');
    } else if (ttsStatus === 'paused') {
      audio.play().catch(() => {});
      setTtsStatus('playing');
    }
  };

  const handleRenameConversation = async (id: string, title: string) => {
    try {
      await apiJson(`/api/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      });
      loadConversations();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not rename conversation.');
    }
  };

  const handleTogglePin = async (id: string, isPinned: boolean) => {
    try {
      await apiJson(`/api/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isPinned }),
      });
      loadConversations();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update pin state.');
    }
  };

  const handleChangeFolder = async (id: string, folder: string) => {
    try {
      await apiJson(`/api/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ folder }),
      });
      loadConversations();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not move conversation.');
    }
  };

  const handleShareConversation = async (id: string) => {
    try {
      const res = await apiJson<{ isShared: boolean; shareToken: string }>(`/api/conversations/${id}/share`, {
        method: 'POST',
        body: JSON.stringify({ isShared: true }),
      });
      const conv = conversations.find((c) => c.id === id);
      const shareUrl = `${window.location.origin}/?share=${res.shareToken}`;
      setShareModal({ open: true, url: shareUrl, title: conv?.title || 'Shared Conversation' });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not share conversation.');
    }
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await apiJson(`/api/conversations/${id}`, { method: 'DELETE' });
      if (activeConversationId === id) {
        await handleNewChat();
      }
      loadConversations();
      showToast('Conversation deleted.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete conversation.');
    }
  };

  const handleContinueToolInChat = async (prompt: string, result: string, toolName: string) => {
    try {
      const convId = await createFreshConversation(`${toolName}: ${prompt.slice(0, 32)}`, activePersonalityId);
      const followUpMessage = `I used the ${toolName} with this prompt:\n"${prompt}"\n\nIt produced:\n${result}\n\nLet's refine or build on this together.`;
      const userMessageId = crypto.randomUUID();
      setMessages([
        {
          id: userMessageId,
          conversation_id: convId,
          role: 'user',
          content: followUpMessage,
          attachments: [],
          linkPreviews: [],
          personality_id: activePersonalityId,
          created_at: new Date().toISOString(),
        },
      ]);
      setInChatSession(true);
      setActiveView('chat');
      await executeChatStream({
        conversationId: convId,
        userMessageId,
        message: followUpMessage,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not continue in chat.');
    }
  };

  // Public Shared Conversation View
  if (sharedView || sharedError) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
        <header className="border-b border-slate-200 dark:border-slate-800 px-6 py-4 flex items-center justify-between bg-white dark:bg-slate-900">
          <AmiLogo />
          <a
            href="/"
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap shrink-0"
          >
            Open AMI&apos;S AI
          </a>
        </header>
        <main className="max-w-3xl mx-auto px-4 py-8 space-y-6">
          {sharedError ? (
            <div className="p-6 rounded-2xl border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900 text-center">
              <p className="text-sm text-rose-600 dark:text-rose-300">{sharedError}</p>
            </div>
          ) : (
            sharedView && (
              <>
                <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500">Shared Conversation</p>
                  <h1 className="font-display text-2xl font-bold mt-1">{sharedView.conversation.title}</h1>
                </div>
                <div className="space-y-5">
                  {sharedView.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`p-4 rounded-2xl border ${
                        m.role === 'user'
                          ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-100 dark:border-blue-900/50'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <p className="text-xs font-semibold text-slate-500 mb-2">
                        {m.role === 'user' ? 'User' : "AMI'S AI"}
                      </p>
                      <MarkdownRenderer content={m.content} />
                    </div>
                  ))}
                </div>
              </>
            )
          )}
        </main>
      </div>
    );
  }

  const currentSuggestions =
    SUGGESTIONS_BY_PERSONALITY[activePersonalityId] || SUGGESTIONS_BY_PERSONALITY.savage;
  const featuredPersonalities = FEATURED_PERSONALITY_IDS.map((id) =>
    personalities.find((p) => p.id === id)
  ).filter((p): p is Personality => Boolean(p));
  const isHomepage =
    activeView === 'chat' && !inChatSession && messages.length === 0 && !isStreaming && !voiceModalOpen;
  const activePersTheme = getPersonalityTheme(activePersonalityId);

  return (
    <div className="h-screen w-full flex overflow-hidden bg-gradient-to-br from-[#EAF5FF] via-[#F5EFFF] to-[#FFEBF4] dark:from-[#0B0F17] dark:via-[#0F1422] dark:to-[#0B0F17] text-slate-900 dark:text-slate-100">
      {/* Collapsible Sidebar */}
      <Sidebar
        isOpen={sidebarOpen}
        onCloseMobile={() => setSidebarOpen(false)}
        activeView={activeView}
        onSelectView={setActiveView}
        conversations={conversations}
        activeConversationId={activeConversationId}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        folderFilter={folderFilter}
        onFolderFilterChange={setFolderFilter}
        onNewChat={handleNewChat}
        onGoHome={handleGoHome}
        onSelectConversation={handleSelectConversation}
        onRenameConversation={handleRenameConversation}
        onTogglePin={handleTogglePin}
        onChangeFolder={handleChangeFolder}
        onShareConversation={handleShareConversation}
        onDeleteConversation={handleDeleteConversation}
        onOpenSettings={(tab = 'appearance') => setSettingsModal({ open: true, tab })}
        user={user}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full relative">
        {/* Top Bar (3-zone clean contract) */}
        <header className="h-14 border-b border-sky-200/70 dark:border-slate-800 bg-white/85 dark:bg-[#0F141F]/90 backdrop-blur-md px-4 flex items-center justify-between gap-8 shrink-0">
          {/* Zone 1: Menu toggle + Title */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              title="Toggle sidebar"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            {!sidebarOpen && (
              <button type="button" onClick={handleGoHome} className="text-left shrink-0">
                <AmiLogo size="sm" />
              </button>
            )}
            {sidebarOpen && (
              <span className="font-display font-semibold text-sm text-slate-800 dark:text-slate-100 truncate">
                {activeView === 'chat'
                  ? !inChatSession && messages.length === 0 && !isStreaming && !voiceModalOpen
                    ? "AMI'S AI"
                    : conversations.find((c) => c.id === activeConversationId)?.title || "AMI'S AI Chat"
                  : activeView === 'tools'
                    ? 'AI Tools Studio'
                    : activeView === 'billing'
                      ? 'Usage & Plans'
                      : 'Admin Console'}
              </span>
            )}
          </div>

          {/* Zone 2: Primary text nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
            <button
              type="button"
              onClick={handleGoHome}
              className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'chat' && !inChatSession && messages.length === 0 && !isStreaming && !voiceModalOpen
                  ? 'text-slate-900 dark:text-white underline underline-offset-4'
                  : ''
              }`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={handleStartChatting}
              className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'chat' && (inChatSession || messages.length > 0 || isStreaming || voiceModalOpen)
                  ? 'text-slate-900 dark:text-white underline underline-offset-4'
                  : ''
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => setActiveView('tools')}
              className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'tools' ? 'text-slate-900 dark:text-white underline underline-offset-4' : ''
              }`}
            >
              AI Tools
            </button>
            <button
              type="button"
              onClick={() => setActiveView('billing')}
              className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'billing' ? 'text-slate-900 dark:text-white underline underline-offset-4' : ''
              }`}
            >
              Usage
            </button>
            <button
              type="button"
              onClick={() => setActiveView('admin')}
              className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'admin' ? 'text-slate-900 dark:text-white underline underline-offset-4' : ''
              }`}
            >
              Admin
            </button>
          </nav>

          {/* Zone 3: Sound + Theme + 1 contextual action */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="relative" ref={soundPopoverRef}>
              <button
                type="button"
                onClick={() => setShowSoundPopover((v) => !v)}
                title={settings.soundEnabled ? 'Interaction sounds on (adjust volume or mute)' : 'Interaction sounds muted'}
                className={`p-2 rounded-lg transition-colors ${
                  settings.soundEnabled
                    ? 'text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-slate-800'
                    : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {settings.soundEnabled && settings.soundVolume > 0 ? (
                  <Volume2 className="w-4 h-4" />
                ) : (
                  <VolumeX className="w-4 h-4" />
                )}
              </button>
              {showSoundPopover && (
                <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-sky-200/90 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-[0_16px_40px_rgba(99,102,241,0.18)] p-3.5 space-y-3 z-50">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      Relaxing Pop Sounds
                    </span>
                    <button
                      type="button"
                      data-sound="none"
                      onClick={() => {
                        const next = !settings.soundEnabled;
                        setSoundPreferences(next, settings.soundVolume);
                        handleUpdateSettings({ soundEnabled: next });
                        if (next) playInteractionSound('pop', true);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                        settings.soundEnabled
                          ? 'bg-gradient-to-r from-sky-500 to-teal-500 text-white'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {settings.soundEnabled ? 'Sound On' : 'Muted'}
                    </button>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>Volume</span>
                      <span className="font-mono tabular-nums">{Math.round((settings.soundVolume ?? 0.45) * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={settings.soundVolume ?? 0.45}
                      onChange={(e) => {
                        const vol = Number(e.target.value);
                        const nextEnabled = vol > 0 ? true : settings.soundEnabled;
                        setSoundPreferences(nextEnabled, vol);
                        handleUpdateSettings({ soundVolume: vol, soundEnabled: nextEnabled });
                      }}
                      className="w-full accent-sky-500"
                    />
                  </div>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                handleUpdateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
              }
              title={settings.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {settings.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {activeView === 'chat' && activeConversationId && messages.length > 0 ? (
              <button
                type="button"
                onClick={() => handleShareConversation(activeConversationId)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Share</span>
              </button>
            ) : activeView !== 'chat' ? (
              <button
                type="button"
                onClick={handleStartChatting}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <span>Open Chat</span>
              </button>
            ) : null}
          </div>
        </header>

        {/* Active Workspace View */}
        {activeView === 'tools' && (
          <div className="flex-1 overflow-y-auto">
            <ToolsStudio tools={tools} onContinueInChat={handleContinueToolInChat} />
          </div>
        )}

        {activeView === 'billing' && (
          <div className="flex-1 overflow-y-auto">
            <BillingView
              user={user}
              onOpenAccountSettings={() => setSettingsModal({ open: true, tab: 'account' })}
            />
          </div>
        )}

        {activeView === 'admin' && (
          <div className="flex-1 overflow-y-auto">
            <AdminDashboard
              user={user}
              hasAdmin={hasAdmin}
              adminPasscodeConfigured={adminPasscodeConfigured}
              onUserUpdated={(u) => {
                setUser(u);
                setHasAdmin(true);
              }}
              onPlatformUpdated={loadBootstrap}
              onOpenSignIn={() => setSettingsModal({ open: true, tab: 'account' })}
            />
          </div>
        )}

        {activeView === 'chat' && (
          <div className="flex-1 flex flex-col min-h-0">
            {isHomepage ? (
              /* Vibrant, Airy, Colourful Homepage */
              <div className="flex-1 overflow-y-auto relative">
                <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
                  {/* Colourful Multi-Hue Gradient Hero */}
                  <motion.section
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.25, ease: 'easeOut' }}
                    className="relative rounded-3xl overflow-hidden border border-sky-200/80 dark:border-indigo-500/25 bg-gradient-to-br from-[#DCF2FF] via-[#F2EBFF] to-[#FFE6F2] dark:from-[#121B2E] dark:via-[#171B36] dark:to-[#221633] shadow-[0_14px_40px_rgba(56,189,248,0.14)]"
                  >
                    <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-5 p-6 sm:p-8 relative z-10">
                      <div className="lg:col-span-7 space-y-4">
                        <AmiLogo size="md" />
                        <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
                          Your AI. Your{' '}
                          <span className="bg-gradient-to-r from-sky-600 via-teal-500 to-pink-500 bg-clip-text text-transparent">
                            Conversations
                          </span>
                          . Your World.
                        </h1>
                        <p className="text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed max-w-md">
                          Smart answers, step-by-step study help, real AI image creation, and live voice conversations in one vibrant workspace.
                        </p>
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={handleStartChatting}
                            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-sky-500 via-teal-500 to-violet-600 hover:from-sky-600 hover:via-teal-600 hover:to-violet-700 text-white text-sm font-semibold tracking-wide transition-all shadow-md hover:-translate-y-0.5"
                          >
                            <span>START CHATTING</span>
                            <ArrowUp className="w-4 h-4 rotate-90" />
                          </button>
                        </div>
                      </div>

                      <div className="lg:col-span-5">
                        <div className="relative h-52 sm:h-56 lg:h-64 rounded-2xl overflow-hidden border border-white/80 dark:border-indigo-500/25 bg-gradient-to-br from-sky-100 via-lavender-100 to-pink-100 dark:from-slate-800 dark:to-indigo-950 shadow-md">
                          {!heroImgFailed ? (
                            <img
                              src={heroAiImg}
                              alt="AMI'S AI luminous visual artwork"
                              loading="eager"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              onError={() => setHeroImgFailed(true)}
                              className="w-full h-full object-cover object-center"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center bg-gradient-to-tr from-sky-200 via-violet-200 to-pink-200">
                              <Sparkles className="w-10 h-10 text-sky-600 opacity-85" />
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </motion.section>

                  {/* Quick Colourful Capability Strip (Interactive, No Clutter) */}
                  <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        handleStartChatting();
                        setInput('Explain ');
                      }}
                      className="p-3.5 rounded-2xl border border-sky-200/80 dark:border-sky-800/60 bg-gradient-to-br from-white via-[#F0F9FF] to-[#E6FCFA] dark:from-slate-900 dark:to-slate-900 text-left hover:-translate-y-0.5 transition-all shadow-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="p-2 rounded-xl bg-gradient-to-br from-sky-500 to-teal-400 text-white shrink-0">
                          <Sparkles className="w-4 h-4" />
                        </span>
                        <span className="text-xs font-semibold text-slate-900 dark:text-white">
                          Smart Chat &amp; Study
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                        Clear explanations, homework help, and context-aware follow-ups.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={handleNewImagePrompt}
                      className="p-3.5 rounded-2xl border border-pink-200/80 dark:border-pink-800/60 bg-gradient-to-br from-white via-[#FFF2F8] to-[#F6EEFF] dark:from-slate-900 dark:to-slate-900 text-left hover:-translate-y-0.5 transition-all shadow-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="p-2 rounded-xl bg-gradient-to-br from-pink-500 to-violet-500 text-white shrink-0">
                          <ImagePlus className="w-4 h-4" />
                        </span>
                        <span className="text-xs font-semibold text-slate-900 dark:text-white">
                          Create Images in Chat
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                        Ask naturally for art, anime, flyers, roses, or wallpapers right inside chat.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveView('chat');
                        setInChatSession(true);
                        setVoiceModalOpen(true);
                      }}
                      className="p-3.5 rounded-2xl border border-teal-200/80 dark:border-teal-800/60 bg-gradient-to-br from-white via-[#EEFCFA] to-[#EFF5FF] dark:from-slate-900 dark:to-slate-900 text-left hover:-translate-y-0.5 transition-all shadow-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="p-2 rounded-xl bg-gradient-to-br from-teal-500 to-sky-500 text-white shrink-0">
                          <Radio className="w-4 h-4" />
                        </span>
                        <span className="text-xs font-semibold text-slate-900 dark:text-white">
                          Speak &amp; Listen Live
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                        Talk naturally with AMI&apos;S AI while keeping your full chat visible.
                      </p>
                    </button>
                  </section>

                  {/* Distinctive 5-Personality Selector */}
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="font-display text-sm font-semibold text-slate-800 dark:text-slate-100">
                        Choose AI Personality
                      </h2>
                      <select
                        id="welcome-personality-select"
                        aria-label="All AI Personalities"
                        value={activePersonalityId}
                        onChange={(e) => handlePersonalitySelect(e.target.value)}
                        className="px-3 py-1.5 rounded-xl border border-sky-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 shadow-2xs"
                      >
                        {personalities.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                      {featuredPersonalities.map((p) => {
                        const selected = p.id === activePersonalityId;
                        const pTheme = getPersonalityTheme(p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handlePersonalitySelect(p.id)}
                            className={`p-3.5 rounded-2xl border text-left transition-all ${
                              selected ? pTheme.activeCard : pTheme.card
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`p-1.5 rounded-lg shrink-0 ${
                                  selected ? pTheme.iconActive : pTheme.iconIdle
                                }`}
                              >
                                {getPersonalityIcon(p.id)}
                              </span>
                              <span className="text-xs font-semibold truncate">{p.name}</span>
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2 mt-2 leading-relaxed">
                              {p.tagline}
                            </p>
                          </button>
                        );
                      })}
                    </div>

                    {(activePersonalityId === 'custom' || showCustomEditor) && (
                      <div className="p-3.5 rounded-2xl border border-violet-200 dark:border-blue-900/60 bg-white/95 dark:bg-slate-900 space-y-2">
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                          Describe your Custom AI Personality
                        </label>
                        <textarea
                          rows={2}
                          value={customPersonalityPrompt}
                          onChange={(e) => {
                            const val = e.target.value;
                            customPersonalityPromptRef.current = val;
                            setCustomPersonalityPrompt(val);
                            handleUpdateSettings({ customPersonalityPrompt: val });
                            if (activeConversationIdRef.current) {
                              apiJson(`/api/conversations/${activeConversationIdRef.current}`, {
                                method: 'PATCH',
                                body: JSON.stringify({
                                  personalityId: activePersonalityIdRef.current,
                                  customPersonalityPrompt: val,
                                }),
                              }).catch(() => {});
                            }
                          }}
                          placeholder="e.g., Speak like a sharp tech founder who uses punchy metaphors..."
                          className="w-full px-3 py-2 rounded-lg border border-sky-200 dark:border-slate-700 bg-sky-50/40 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                    )}
                  </section>
                </div>
              </div>
            ) : (
              /* Colourful Active Chat Interface */
              <>
                {/* Active Personality Bar */}
                <div className="border-b border-sky-200/70 dark:border-slate-800 bg-gradient-to-r from-white/90 via-[#F2F8FF]/90 to-[#FFF2F8]/90 dark:from-[#0F141F]/90 dark:via-[#121829]/90 dark:to-[#0F141F]/90 px-4 sm:px-6 py-2.5 shrink-0">
                  <div className="max-w-3xl mx-auto space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`p-1.5 rounded-lg shrink-0 ${activePersTheme.iconActive}`}>
                          {getPersonalityIcon(activePersonality.id)}
                        </span>
                        <label htmlFor="active-personality-select" className="text-xs text-slate-600 dark:text-slate-400 shrink-0 font-medium">
                          Personality:
                        </label>
                        <select
                          id="active-personality-select"
                          value={activePersonalityId}
                          onChange={(e) => handlePersonalitySelect(e.target.value)}
                          className="px-2.5 py-1 rounded-lg border border-sky-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white"
                        >
                          {personalities.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleNewImagePrompt}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-pink-600 dark:text-pink-300 bg-pink-50/90 dark:bg-pink-950/40 hover:bg-pink-100 dark:hover:bg-pink-900/50 transition-colors whitespace-nowrap shrink-0"
                        >
                          <ImagePlus className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Create Image</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleNewChat}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-sky-100/70 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>New Chat</span>
                        </button>
                      </div>
                    </div>

                    {(activePersonalityId === 'custom' || showCustomEditor) && (
                      <div className="p-2.5 rounded-xl border border-violet-200 dark:border-blue-900/60 bg-white dark:bg-slate-900 space-y-1.5">
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          Custom Personality Instructions
                        </label>
                        <textarea
                          rows={2}
                          value={customPersonalityPrompt}
                          onChange={(e) => {
                            const val = e.target.value;
                            customPersonalityPromptRef.current = val;
                            setCustomPersonalityPrompt(val);
                            handleUpdateSettings({ customPersonalityPrompt: val });
                            if (activeConversationIdRef.current) {
                              apiJson(`/api/conversations/${activeConversationIdRef.current}`, {
                                method: 'PATCH',
                                body: JSON.stringify({
                                  personalityId: activePersonalityIdRef.current,
                                  customPersonalityPrompt: val,
                                }),
                              }).catch(() => {});
                            }
                          }}
                          placeholder="Describe the tone, persona, or style you want AMI'S AI to adopt..."
                          className="w-full px-3 py-1.5 rounded-lg border border-sky-200 dark:border-slate-700 bg-sky-50/40 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Spacious Scrollable Chat Area */}
                <div className="flex-1 overflow-y-auto">
                  {messages.length === 0 && !isStreaming ? (
                    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
                      <div className="text-center space-y-2.5 max-w-xl mx-auto p-6 rounded-3xl border border-sky-200/70 dark:border-slate-800 bg-gradient-to-br from-white/90 via-[#F2F8FF]/90 to-[#FFF1F8]/90 dark:from-slate-900/80 dark:to-slate-900 shadow-xs">
                        <div className={`inline-flex items-center justify-center w-12 h-12 rounded-2xl mx-auto ${activePersTheme.iconActive}`}>
                          {getPersonalityIcon(activePersonality.id)}
                        </div>
                        <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                          {activePersonality.name}
                        </h2>
                        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                          {getPersonalityGreeting(activePersonalityId, customPersonalityPrompt)}
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {currentSuggestions.map((prompt, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => handleSendMessage(prompt)}
                            className={`p-3.5 rounded-2xl border text-left transition-all group shadow-2xs hover:-translate-y-0.5 ${
                              idx % 2 === 0
                                ? 'border-sky-200/80 dark:border-slate-800 bg-gradient-to-br from-white to-sky-50/70 dark:from-slate-900 dark:to-slate-900 hover:border-sky-400'
                                : 'border-pink-200/80 dark:border-slate-800 bg-gradient-to-br from-white to-pink-50/70 dark:from-slate-900 dark:to-slate-900 hover:border-pink-400'
                            }`}
                          >
                            <p className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 group-hover:text-sky-700 dark:group-hover:text-sky-300 transition-colors">
                              {prompt}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-6">

                  {/* Message Thread */}
                  {messages.map((msg) => {
                    const isUser = msg.role === 'user';
                    const isEditing = editingMsgId === msg.id;
                    const msgPersTheme = getPersonalityTheme(msg.personality_id || activePersonalityId);
                    const msgPersObj = personalities.find((p) => p.id === msg.personality_id);

                    return (
                      <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                        <div
                          className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3.5 ${
                            isUser
                              ? 'bg-gradient-to-r from-sky-500 via-blue-600 to-violet-600 text-white shadow-sm'
                              : 'bg-white/95 dark:bg-slate-900 border border-sky-200/75 dark:border-slate-800 text-slate-900 dark:text-slate-100 shadow-[0_6px_24px_rgba(56,189,248,0.08)]'
                          }`}
                        >
                          {!isUser && (
                            <div className="flex items-center gap-1.5 mb-2">
                              <span className={`p-1 rounded-md ${msgPersTheme.iconActive}`}>
                                {getPersonalityIcon(msg.personality_id || activePersonalityId)}
                              </span>
                              <span className={`text-[11px] font-semibold ${msgPersTheme.label}`}>
                                {msgPersObj?.name || "AMI'S AI"}
                              </span>
                            </div>
                          )}

                          {/* Attachments & Generated Images */}
                          {msg.attachments && msg.attachments.length > 0 && (
                            <div className="space-y-3 mb-2.5">
                              {msg.attachments.map((att) => (
                                <div key={att.id}>
                                  {att.kind === 'image' ? (
                                    <div className="space-y-2.5">
                                      <div className="relative group/img rounded-2xl overflow-hidden border border-sky-200/70 dark:border-slate-700 bg-gradient-to-br from-sky-50 via-violet-50 to-pink-50 dark:from-slate-800 dark:to-slate-900">
                                        <img
                                          src={att.url}
                                          alt={att.imagePrompt || att.originalName}
                                          referrerPolicy="no-referrer"
                                          onClick={() => setLightboxImage(att)}
                                          className="max-h-80 w-auto rounded-2xl object-contain cursor-zoom-in mx-auto"
                                        />
                                      </div>

                                      {/* Image Controls (View, Save, Regenerate, Variations, Edit, New Image) */}
                                      {!isUser && (
                                        <div className="space-y-2">
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() => setLightboxImage(att)}
                                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 dark:hover:bg-sky-900/60 text-sky-700 dark:text-sky-200 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0"
                                            >
                                              <Eye className="w-3 h-3" />
                                              <span>View</span>
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleSaveImage(att)}
                                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/50 dark:hover:bg-teal-900/60 text-teal-700 dark:text-teal-200 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0"
                                            >
                                              <Download className="w-3 h-3" />
                                              <span>Save</span>
                                            </button>
                                            <button
                                              type="button"
                                              disabled={isStreaming}
                                              onClick={() => handleImageAction(att, 'regenerate')}
                                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-50 hover:bg-violet-100 dark:bg-violet-950/50 dark:hover:bg-violet-900/60 text-violet-700 dark:text-violet-200 text-[11px] font-medium transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
                                            >
                                              <RefreshCw className="w-3 h-3" />
                                              <span>Regenerate</span>
                                            </button>
                                            <button
                                              type="button"
                                              disabled={isStreaming}
                                              onClick={() => handleImageAction(att, 'variation')}
                                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-pink-50 hover:bg-pink-100 dark:bg-pink-950/50 dark:hover:bg-pink-900/60 text-pink-700 dark:text-pink-200 text-[11px] font-medium transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
                                            >
                                              <Layers className="w-3 h-3" />
                                              <span>Variations</span>
                                            </button>
                                            <button
                                              type="button"
                                              disabled={isStreaming}
                                              onClick={() => {
                                                if (inlineEditAttId === att.id) {
                                                  setInlineEditAttId(null);
                                                } else {
                                                  setInlineEditAttId(att.id);
                                                  setInlineEditPrompt('');
                                                }
                                              }}
                                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-200 text-[11px] font-medium transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
                                            >
                                              <Wand2 className="w-3 h-3" />
                                              <span>Edit</span>
                                            </button>
                                            <button
                                              type="button"
                                              onClick={handleNewImagePrompt}
                                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-200 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0"
                                            >
                                              <ImagePlus className="w-3 h-3" />
                                              <span>New Image</span>
                                            </button>
                                          </div>

                                          {inlineEditAttId === att.id && (
                                            <form
                                              onSubmit={(e) => {
                                                e.preventDefault();
                                                handleImageAction(att, 'edit', inlineEditPrompt);
                                              }}
                                              className="flex items-center gap-2 pt-1"
                                            >
                                              <input
                                                type="text"
                                                autoFocus
                                                value={inlineEditPrompt}
                                                onChange={(e) => setInlineEditPrompt(e.target.value)}
                                                placeholder="Describe changes (e.g., add golden butterflies, make sunset glow)..."
                                                className="flex-1 min-w-0 px-3 py-1.5 rounded-xl border border-sky-200 dark:border-slate-700 bg-sky-50/50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                                              />
                                              <button
                                                type="submit"
                                                disabled={!inlineEditPrompt.trim() || isStreaming}
                                                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-violet-500 text-white text-xs font-medium disabled:opacity-40 whitespace-nowrap shrink-0"
                                              >
                                                Apply Edit
                                              </button>
                                            </form>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  ) : att.kind === 'audio' ? (
                                    <div className="p-2.5 rounded-xl bg-black/10 dark:bg-white/10 space-y-1">
                                      <p className="text-[11px] font-medium opacity-90">
                                        Voice Message ({att.originalName})
                                      </p>
                                      <audio controls src={att.url} className="w-full max-w-xs h-9" />
                                    </div>
                                  ) : (
                                    <a
                                      href={att.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-black/10 dark:bg-white/10 text-xs font-medium hover:opacity-90"
                                    >
                                      <FileText className="w-4 h-4 shrink-0" />
                                      <span className="truncate max-w-[220px]">{att.originalName}</span>
                                    </a>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Message Body */}
                          {isEditing ? (
                            <div className="space-y-2 min-w-[260px]">
                              <textarea
                                rows={3}
                                value={editingMsgText}
                                onChange={(e) => setEditingMsgText(e.target.value)}
                                onPaste={(e) => {
                                  const pasted = e.clipboardData?.getData('text') || '';
                                  if (pasted && containsUrl(pasted)) {
                                    e.preventDefault();
                                    const msg = "Pasting URLs is not allowed in AMI'S AI.";
                                    setChatError(msg);
                                    showToast(msg);
                                  }
                                }}
                                className="w-full px-3 py-2 rounded-lg bg-white text-slate-900 text-sm focus:outline-none"
                              />
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingMsgId(null)}
                                  className="px-2.5 py-1 rounded-lg bg-white/20 text-white text-xs"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleEditMessageSubmit(msg.id)}
                                  className="px-3 py-1 rounded-lg bg-white text-blue-700 text-xs font-semibold"
                                >
                                  Save &amp; Resend
                                </button>
                              </div>
                            </div>
                          ) : isUser ? (
                            <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                          ) : (
                            <MarkdownRenderer content={msg.content} />
                          )}

                          {/* Link Previews */}
                          {msg.linkPreviews && msg.linkPreviews.length > 0 && (
                            <div className="mt-3 space-y-2">
                              {msg.linkPreviews.map((lp, idx) => (
                                <LinkPreviewCard key={idx} preview={lp} />
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Message Actions & Timestamp */}
                        {!isEditing && (
                          <div className="flex items-center gap-1.5 mt-1.5 px-1">
                            {msg.created_at && (
                              <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 mr-1">
                                {formatMessageTime(msg.created_at)}
                              </span>
                            )}
                            {!msg.id.startsWith('temp_') && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleCopyMessage(msg.id, msg.content)}
                                  title="Copy message"
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
                                >
                                  {copiedMsgId === msg.id ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                {isUser ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMsgId(msg.id);
                                      setEditingMsgText(msg.content);
                                    }}
                                    title="Edit message"
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                ) : (
                                  <>
                                    {speakingMsgId === msg.id ? (
                                      <div className="inline-flex items-center gap-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 px-1.5 py-0.5">
                                        {ttsStatus === 'loading' ? (
                                          <span className="text-[11px] text-blue-600 dark:text-blue-300 px-1">
                                            Preparing audio...
                                          </span>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={handleTogglePauseResumeSpeech}
                                            title={ttsStatus === 'paused' ? 'Resume speech' : 'Pause speech'}
                                            className="p-1 rounded text-blue-600 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                                          >
                                            {ttsStatus === 'paused' ? (
                                              <Play className="w-3.5 h-3.5" />
                                            ) : (
                                              <Pause className="w-3.5 h-3.5" />
                                            )}
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={stopSpeechPlayback}
                                          title="Stop speaking"
                                          className="p-1 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/60 transition-colors"
                                        >
                                          <VolumeX className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setSettingsModal({ open: true, tab: 'voice' })}
                                          title="Voice & speed settings"
                                          className="text-[11px] font-medium text-slate-500 hover:text-blue-600 px-1"
                                        >
                                          {settings.voiceName} · {settings.voiceSpeed.toFixed(1)}x
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => handleSpeakMessage(msg)}
                                        title="Listen to response"
                                        className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
                                      >
                                        <Volume2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleRegenerate(msg.id)}
                                      disabled={isStreaming}
                                      title="Regenerate response"
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors disabled:opacity-40"
                                    >
                                      <RefreshCw className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Streaming Assistant Message / Image Generation Progress */}
                  {isStreaming && (
                    <div className="flex flex-col items-start">
                      <div className="max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3.5 bg-white/95 dark:bg-slate-900 border border-sky-200/80 dark:border-slate-800 shadow-[0_6px_24px_rgba(56,189,248,0.08)]">
                        {imageStatusText ? (
                          <div className="space-y-3 min-w-[240px] sm:min-w-[300px]">
                            <div className="flex items-center gap-2 text-sm font-medium text-sky-700 dark:text-sky-300">
                              <Sparkles className="w-4 h-4 animate-spin text-pink-500" />
                              <span>{imageStatusText}</span>
                            </div>
                            <div className="h-44 w-full rounded-2xl bg-gradient-to-br from-sky-100 via-violet-100 to-pink-100 dark:from-slate-800 dark:via-indigo-950 dark:to-slate-800 animate-pulse flex items-center justify-center border border-sky-200/60 dark:border-slate-700">
                              <ImagePlus className="w-8 h-8 text-sky-500/60" />
                            </div>
                          </div>
                        ) : streamingText ? (
                          <MarkdownRenderer content={streamingText} />
                        ) : (
                          <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                            <RefreshCw className="w-4 h-4 animate-spin text-sky-500" />
                            <span>{activePersonality.name} is thinking...</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {chatError && (
                    <div className="p-3.5 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-700 dark:text-rose-200 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{chatError}</span>
                      </div>
                      {lastFailedSend && (
                        <button
                          type="button"
                          onClick={async () => {
                            const retryPayload = lastFailedSend;
                            let convId = retryPayload.conversationId;
                            if (!convId && creatingConvPromiseRef.current) {
                              try {
                                convId = await creatingConvPromiseRef.current;
                              } catch {
                                convId = null;
                              }
                            }
                            if (!convId) {
                              try {
                                convId = await createFreshConversation(retryPayload.message, activePersonalityId);
                              } catch {
                                return;
                              }
                            }
                            await executeChatStream({ ...retryPayload, conversationId: convId });
                          }}
                          className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium shrink-0"
                        >
                          Retry
                        </button>
                      )}
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Inline Live Voice Conversation Dock (keeps chat visible above) */}
            <VoiceConversationModal
              isOpen={voiceModalOpen}
              onClose={() => setVoiceModalOpen(false)}
              personality={activePersonality}
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              onSendSpokenTurn={handleSendVoiceTurn}
              onInterruptStream={handleStopGeneration}
            />

            {/* Bottom Composer (cleanly anchored at bottom on Homepage and Chat Screen) */}
            <div className="border-t border-sky-200/70 dark:border-slate-800 bg-white/90 dark:bg-[#0F141F]/95 backdrop-blur-md px-4 py-3 shrink-0">
              <div className="max-w-3xl mx-auto space-y-2.5">
                {/* Pending Attachments */}
                {attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {attachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-sky-200 dark:border-slate-700 bg-sky-50/60 dark:bg-slate-800 text-xs"
                      >
                        {att.kind === 'image' ? (
                          <img src={att.url} alt={att.originalName} className="w-6 h-6 rounded object-cover" />
                        ) : (
                          <FileText className="w-4 h-4 text-sky-600" />
                        )}
                        <span className="max-w-[160px] truncate font-medium text-slate-800 dark:text-slate-200">
                          {att.originalName}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveAttachment(att.id)}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Voice Recorder Mode OR Text Composer */}
                {showRecorder ? (
                  <VoiceRecorder
                    onSendAudio={handleSendAudioMessage}
                    onCancel={() => setShowRecorder(false)}
                  />
                ) : (
                  <div className="relative rounded-2xl border border-sky-200/90 dark:border-slate-700 bg-gradient-to-r from-[#F6FBFF] via-white to-[#FFF7FB] dark:from-slate-900 dark:via-slate-900 dark:to-slate-900 p-2 focus-within:ring-2 focus-within:ring-sky-400/35 transition-shadow shadow-xs">
                    {showEmojiPicker && (
                      <div className="absolute bottom-full left-0 mb-2 z-40">
                        <EmojiPicker
                          isOpen={showEmojiPicker}
                          onClose={() => setShowEmojiPicker(false)}
                          onSelect={handleInsertEmoji}
                        />
                      </div>
                    )}
                    <textarea
                      ref={composerTextareaRef}
                      rows={2}
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      onPaste={(e) => {
                        const pasted = e.clipboardData?.getData('text') || '';
                        if (pasted && containsUrl(pasted)) {
                          e.preventDefault();
                          const msg =
                            "Pasting URLs is not allowed in AMI'S AI. Please type your question or upload a file instead.";
                          setChatError(msg);
                          showToast(msg);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (settings.enterToSend && e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          setShowEmojiPicker(false);
                          handleSendMessage();
                        }
                      }}
                      placeholder={`Message ${activePersonality.name} or ask to create an image...`}
                      className="w-full px-3 py-1.5 bg-transparent text-sm sm:text-[15px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none resize-none max-h-48"
                    />
                    <div className="flex items-center justify-between gap-2 pt-1.5 px-1">
                      <div className="flex items-center gap-1">
                        <input
                          ref={fileInputRef}
                          type="file"
                          multiple
                          accept="image/*,.pdf,.txt,.md,.csv,.json,.doc,.docx,.js,.ts,.tsx,.py,.html,.css,audio/*"
                          onChange={(e) => handleFileUpload(e.target.files)}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={uploadingFile}
                          title="Attach files or images"
                          className="p-2 rounded-xl text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-slate-800 transition-colors"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          data-emoji-toggle="true"
                          data-sound="emoji"
                          onClick={() => setShowEmojiPicker((v) => !v)}
                          title="Insert emoji"
                          className={`p-2 rounded-xl transition-colors ${
                            showEmojiPicker
                              ? 'bg-gradient-to-r from-pink-100 to-violet-100 text-pink-600 dark:bg-pink-950/50 dark:text-pink-300'
                              : 'text-violet-600 dark:text-violet-400 hover:bg-violet-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Smile className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveView('chat');
                            setInChatSession(true);
                            setShowEmojiPicker(false);
                            setShowRecorder(true);
                          }}
                          title="Record voice message"
                          className="p-2 rounded-xl text-pink-600 dark:text-pink-400 hover:bg-pink-50 dark:hover:bg-slate-800 transition-colors"
                        >
                          <Mic className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          data-sound="voice"
                          onClick={() => {
                            setActiveView('chat');
                            setShowEmojiPicker(false);
                            setVoiceModalOpen((v) => {
                              const next = !v;
                              if (next) setInChatSession(true);
                              return next;
                            });
                          }}
                          title="Toggle live voice conversation"
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                            voiceModalOpen
                              ? 'bg-gradient-to-r from-teal-500 to-sky-500 text-white shadow-xs'
                              : 'text-teal-700 dark:text-teal-300 bg-gradient-to-r from-teal-50 via-sky-50 to-violet-50 dark:bg-blue-950/30 hover:from-teal-100 hover:to-violet-100'
                          }`}
                        >
                          <Radio className="w-3.5 h-3.5" />
                          <span>Voice Live</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        {uploadingFile && (
                          <span className="text-xs text-slate-500">Uploading...</span>
                        )}
                        {isStreaming ? (
                          <button
                            type="button"
                            onClick={handleStopGeneration}
                            title="Stop generation"
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                          >
                            <Square className="w-3.5 h-3.5 fill-current" />
                            <span>Stop</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            data-sound="send"
                            onClick={() => {
                              setShowEmojiPicker(false);
                              handleSendMessage();
                            }}
                            disabled={(!input.trim() && attachments.length === 0) || uploadingFile}
                            title="Send message"
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-violet-500 to-pink-500 hover:from-sky-600 hover:via-violet-600 hover:to-pink-600 text-white text-xs font-semibold transition-all disabled:opacity-40 whitespace-nowrap shrink-0 shadow-xs"
                          >
                            <ArrowUp className="w-4 h-4" />
                            <span className="hidden sm:inline">Send</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Settings Modal */}
      <SettingsModal
        isOpen={settingsModal.open}
        initialTab={settingsModal.tab}
        onClose={() => setSettingsModal((s) => ({ ...s, open: false }))}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        personalities={personalities}
        user={user}
        onUserChange={(u) => {
          setUser(u);
          loadBootstrap();
          loadConversations();
        }}
        onHistoryCleared={() => {
          handleNewChat();
          loadConversations();
        }}
        allowRegistration={status?.allowRegistration ?? true}
      />

      {/* Share Link Modal */}
      {shareModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                Share Conversation
              </h3>
              <button
                type="button"
                onClick={() => setShareModal({ open: false, url: '', title: '' })}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Anyone with this link can view a read-only snapshot of &ldquo;{shareModal.title}&rdquo;.
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={shareModal.url}
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono"
              />
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(shareModal.url);
                  showToast('Share link copied to clipboard.');
                }}
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium shrink-0"
              >
                Copy Link
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Image Lightbox Modal */}
      <ImageLightbox
        image={lightboxImage}
        onClose={() => setLightboxImage(null)}
        onSave={handleSaveImage}
        onRegenerate={(att) => handleImageAction(att, 'regenerate')}
        onVariation={(att) => handleImageAction(att, 'variation')}
        onStartEdit={(att) => {
          setInlineEditAttId(att.id);
          setInlineEditPrompt('');
        }}
      />

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-violet-600 text-white text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
