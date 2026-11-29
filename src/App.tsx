import {
  AlertCircle,
  ArrowUp,
  Check,
  Copy,
  FileText,
  Globe,
  Link2,
  Menu,
  Mic,
  Moon,
  Paperclip,
  Pencil,
  Radio,
  RefreshCw,
  Share2,
  Sparkles,
  Square,
  Sun,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import heroAiImg from './assets/images/amis-hero-ai.jpg';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AmiLogo } from './components/AmiLogo.tsx';
import { BillingView } from './components/BillingView.tsx';
import { LinkPreviewCard } from './components/LinkPreviewCard.tsx';
import { MarkdownRenderer } from './components/MarkdownRenderer.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { Sidebar, type WorkspaceView } from './components/Sidebar.tsx';
import { ToolsStudio } from './components/ToolsStudio.tsx';
import { VoiceConversationModal } from './components/VoiceConversationModal.tsx';
import { VoiceRecorder } from './components/VoiceRecorder.tsx';
import { apiJson, getWorkspaceId, streamSse } from './lib/api.ts';
import type {
  Conversation,
  LinkPreviewData,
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
  defaultPersonalityId: 'friendly',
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
};

const SUGGESTIONS_BY_PERSONALITY: Record<string, string[]> = {
  friendly: [
    'Help me plan a productive and joyful weekend routine',
    'Explain how neural networks learn using a simple everyday analogy',
    'Draft a warm welcome message for a new team member',
    'Brainstorm 5 creative side-project ideas I can build this month',
  ],
  savage: [
    'Roast my habit of opening 47 browser tabs and never closing them',
    'Give me brutal honesty on why my New Year resolutions fail by February',
    'Critique my excuse for procrastinating on my biggest goal today',
    'Tell me the harsh truth about chasing perfectionism',
  ],
  funny: [
    'Explain cryptocurrency like a confused medieval merchant',
    'Write an overly dramatic apology note from a cat who knocked over a mug',
    'Give me 5 absurdly funny excuses for being 5 minutes late to a Zoom call',
    'Describe Monday mornings as a nature documentary',
  ],
  serious: [
    'Outline a 90-day strategic roadmap for launching a B2B software product',
    'Compare SQLite, PostgreSQL, and Redis for high-throughput read workloads',
    'Summarize the key economic drivers behind global supply chain resilience',
    'Create a strict risk-assessment checklist for production deployments',
  ],
  professional: [
    'Draft an executive summary for a quarterly product growth review',
    'Write a diplomatic email declining a scope expansion without losing goodwill',
    'Structure a stakeholder presentation for an AI adoption initiative',
    'Provide a framework for evaluating vendor SLAs and security compliance',
  ],
  creative: [
    'Invent an original sci-fi short story set inside a floating library',
    'Help me brainstorm 6 unique concepts for an interactive mobile app',
    'Explain photosynthesis as a vivid poetic story for a biology assignment',
    'Design a bold marketing campaign tagline and visual theme from scratch',
  ],
  sarcastic: [
    'Congratulate me on scheduling another meeting that could have been an email',
    'Explain why "we will fix it in post" always ends peacefully',
    'Give me an enthusiastic review of waiting on hold for customer support',
    'Translate corporate buzzwords like "synergize bandwidth" into plain English',
  ],
  custom: [
    'Introduce yourself using the custom personality I configured',
    'Help me solve a tricky problem in your custom communication style',
    'Write a short pitch following my exact tone instructions',
    'Give me feedback on a creative idea in character',
  ],
};

const MAIN_WELCOME_GREETING =
  "Hey there! 👋 Welcome to AMI'S AI! I'm ready to chat, answer your questions, help with homework, explore ideas and make your day more interesting. What's on your mind?";

const WELCOME_GREETINGS: Record<string, string> = {
  savage: "Oh, look who's here! 😂 What are we getting into today?",
  friendly: "Hey! 💜 It's lovely to have you here. How can I help?",
  funny: "Well, well, well! 😂 What adventure are we starting today?",
  professional: "Welcome to AMI'S AI. How may I assist you today?",
  serious: "Welcome. I'm ready to help. What would you like to discuss?",
  creative: "Hey, creative mind! ✨ What amazing idea are we exploring today?",
  sarcastic: "Oh, fantastic—another brilliant conversation awaits. What are we tackling today?",
};

function getPersonalityGreeting(personalityId: string, customPrompt: string): string {
  if (personalityId === 'custom') {
    const cleaned = customPrompt.trim().replace(/\s+/g, ' ');
    if (cleaned) {
      const preview = cleaned.length > 70 ? `${cleaned.slice(0, 70)}...` : cleaned;
      return `Custom mode active ("${preview}") — I'm tuned into your style. What would you like to explore today?`;
    }
    return 'Your Custom AI style is ready! Describe how you want me to talk above, or start chatting right away.';
  }
  return WELCOME_GREETINGS[personalityId] || WELCOME_GREETINGS.friendly;
}

function formatMessageTime(isoString?: string): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeView, setActiveView] = useState<WorkspaceView>('chat');

  const [status, setStatus] = useState<PlatformStatus | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const [hasAdmin, setHasAdmin] = useState(false);
  const [adminPasscodeConfigured, setAdminPasscodeConfigured] = useState(false);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);

  const [personalities, setPersonalities] = useState<Personality[]>([]);
  const [tools, setTools] = useState<ToolItem[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [folderFilter, setFolderFilter] = useState('All');

  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [activePersonalityId, setActivePersonalityId] = useState('friendly');
  const [customPersonalityPrompt, setCustomPersonalityPrompt] = useState('');
  const [showCustomEditor, setShowCustomEditor] = useState(false);

  // Composer state
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [linkPreviews, setLinkPreviews] = useState<LinkPreviewData[]>([]);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [showRecorder, setShowRecorder] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);

  // Message editing & audio playback
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgText, setEditingMsgText] = useState('');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);

  // Modals
  const [settingsModal, setSettingsModal] = useState<{
    open: boolean;
    tab: 'appearance' | 'personality' | 'voice' | 'chat' | 'privacy' | 'account';
  }>({ open: false, tab: 'appearance' });
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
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
  const initializedPersonalityRef = useRef(false);
  const [heroImgSrc, setHeroImgSrc] = useState<string>(heroAiImg);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [lastFailedSend, setLastFailedSend] = useState<{
    conversationId: string | null;
    userMessageId: string;
    message: string;
    attachments?: UploadedAttachment[];
    audioUploadId?: string | null;
    audioDurationSec?: number | null;
    linkPreviews?: LinkPreviewData[];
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
      setUsage(meRes.usage);
      setSettings(meRes.settings);
      setHasAdmin(meRes.hasAdmin);
      setAdminPasscodeConfigured(meRes.adminPasscodeConfigured);
      setPersonalities(persRes.personalities);
      setTools(toolsRes.tools);
      if (!initializedPersonalityRef.current) {
        initializedPersonalityRef.current = true;
        setActivePersonalityId(meRes.settings.defaultPersonalityId || 'friendly');
        setCustomPersonalityPrompt(meRes.settings.customPersonalityPrompt || '');
      }
    } catch {
      // Initial load error handled cleanly
    }
  }, []);

  const loadConversations = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (folderFilter !== 'All') params.set('folder', folderFilter);
      const res = await apiJson<{ conversations: Conversation[] }>(
        `/api/conversations?${params.toString()}`
      );
      setConversations(res.conversations);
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
        id: 'friendly',
        name: 'Friendly AI',
        tagline: 'Warm, encouraging, and patient',
        description: '',
        voice_style_hint: 'Warm',
        is_enabled: 1,
        sort_order: 1,
      },
    [personalities, activePersonalityId]
  );

  const handleUpdateSettings = async (partial: Partial<UserSettings>) => {
    const merged = { ...settings, ...partial };
    setSettings(merged);
    try {
      const res = await apiJson<{ settings: UserSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(partial),
      });
      setSettings(res.settings);
    } catch {
      // Keep optimistic state if offline
    }
  };

  const handleSelectConversation = async (id: string) => {
    setActiveView('chat');
    setChatError(null);
    setEditingMsgId(null);
    try {
      const data = await apiJson<{ conversation: Conversation; messages: Message[] }>(
        `/api/conversations/${id}`
      );
      setActiveConversationId(data.conversation.id);
      setMessages(data.messages);
      setActivePersonalityId(data.conversation.personality_id || settings.defaultPersonalityId);
      setCustomPersonalityPrompt(
        data.conversation.custom_personality_prompt || settings.customPersonalityPrompt || ''
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not open conversation.');
    }
  };

  const createFreshConversation = useCallback(
    async (titleHint?: string, personalityOverride?: string) => {
      const chosenPersonality = personalityOverride || activePersonalityId || settings.defaultPersonalityId || 'friendly';
      const cleanTitle = (titleHint || 'New Conversation').trim().replace(/\s+/g, ' ').slice(0, 52) || 'New Conversation';
      const res = await apiJson<{ conversation: Conversation }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({
          title: cleanTitle,
          personalityId: chosenPersonality,
          customPersonalityPrompt,
          folder: folderFilter !== 'All' ? folderFilter : 'General',
        }),
      });
      setActiveConversationId(res.conversation.id);
      setConversations((prev) => [res.conversation, ...prev.filter((c) => c.id !== res.conversation.id)]);
      return res.conversation.id;
    },
    [activePersonalityId, customPersonalityPrompt, folderFilter, settings.defaultPersonalityId]
  );

  const handleNewChat = async () => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
    setStreamingText('');
    setMessages([]);
    setAttachments([]);
    setLinkPreviews([]);
    setChatError(null);
    setLastFailedSend(null);
    setActiveView('chat');
    try {
      await createFreshConversation('New Conversation', activePersonalityId);
    } catch {
      setActiveConversationId(null);
    }
  };

  const handlePersonalitySelect = async (id: string) => {
    initializedPersonalityRef.current = true;
    setActivePersonalityId(id);
    if (id === 'custom') {
      setShowCustomEditor(true);
    } else {
      setShowCustomEditor(false);
    }
    if (activeConversationId) {
      await apiJson(`/api/conversations/${activeConversationId}`, {
        method: 'PATCH',
        body: JSON.stringify({ personalityId: id, customPersonalityPrompt }),
      }).catch(() => {});
      loadConversations();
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

  const handleFetchLinkPreview = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const raw = linkUrlInput.trim();
    if (!raw) return;
    const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    setLinkLoading(true);
    setLinkError(null);
    try {
      const res = await apiJson<{ preview: LinkPreviewData }>('/api/link-preview', {
        method: 'POST',
        body: JSON.stringify({ url: normalized }),
      });
      setLinkPreviews((prev) => [...prev, res.preview]);
      setLinkUrlInput('');
      setShowLinkInput(false);
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : 'Could not load link preview.');
    } finally {
      setLinkLoading(false);
    }
  };

  const executeChatStream = async (payload: {
    conversationId: string | null;
    userMessageId?: string;
    message: string;
    attachments?: UploadedAttachment[];
    audioUploadId?: string | null;
    audioDurationSec?: number | null;
    linkPreviews?: LinkPreviewData[];
    editMessageId?: string | null;
    regenerateFromMessageId?: string | null;
  }) => {
    setIsStreaming(true);
    setStreamingText('');
    setChatError(null);
    setLastFailedSend(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;
    let resolvedConvId = payload.conversationId;
    let accumulatedReply = '';
    const clientMsgId = payload.userMessageId || crypto.randomUUID();

    try {
      await streamSse(
        '/api/chat/stream',
        {
          ...payload,
          userMessageId: clientMsgId,
          personalityId: activePersonalityId,
          customPersonalityPrompt,
        },
        {
          signal: controller.signal,
          onEvent: (ev) => {
            if (ev.type === 'meta' && typeof ev.conversationId === 'string') {
              resolvedConvId = ev.conversationId;
              setActiveConversationId(ev.conversationId);
            } else if (ev.type === 'chunk' && typeof ev.text === 'string') {
              accumulatedReply += ev.text;
              setStreamingText((prev) => prev + ev.text);
            } else if (ev.type === 'done') {
              if (ev.usage && typeof ev.usage === 'object') {
                setUsage(ev.usage as UsageInfo);
              }
            } else if (ev.type === 'error') {
              const errStr = String(ev.error || 'AI generation failed.');
              setChatError(errStr);
              if (!payload.editMessageId && !payload.regenerateFromMessageId) {
                setLastFailedSend({
                  conversationId: resolvedConvId,
                  userMessageId: clientMsgId,
                  message: payload.message,
                  attachments: payload.attachments,
                  audioUploadId: payload.audioUploadId,
                  audioDurationSec: payload.audioDurationSec,
                  linkPreviews: payload.linkPreviews,
                });
              }
            }
          },
        }
      );

      if (resolvedConvId) {
        try {
          const refreshed = await apiJson<{ conversation: Conversation; messages: Message[] }>(
            `/api/conversations/${resolvedConvId}`
          );
          if (refreshed.messages.length > 0) {
            setMessages(refreshed.messages);
          }
          setActivePersonalityId(refreshed.conversation.personality_id || activePersonalityId);
        } catch {
          // Keep optimistic + streamed messages intact if refresh fails transiently
          if (accumulatedReply.trim()) {
            setMessages((prev) => [
              ...prev,
              {
                id: `local_ai_${Date.now()}`,
                conversation_id: resolvedConvId!,
                role: 'assistant',
                content: accumulatedReply,
                attachments: [],
                linkPreviews: [],
                personality_id: activePersonalityId,
                created_at: new Date().toISOString(),
              },
            ]);
          }
        }
        loadConversations();
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setChatError(err instanceof Error ? err.message : 'Failed to communicate with AMI\'S AI.');
        if (!payload.editMessageId && !payload.regenerateFromMessageId) {
          setLastFailedSend({
            conversationId: resolvedConvId,
            userMessageId: clientMsgId,
            message: payload.message,
            attachments: payload.attachments,
            audioUploadId: payload.audioUploadId,
            audioDurationSec: payload.audioDurationSec,
            linkPreviews: payload.linkPreviews,
          });
        }
      }
    } finally {
      setIsStreaming(false);
      setStreamingText('');
    }
  };

  const handleSendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if ((!text && attachments.length === 0 && linkPreviews.length === 0) || isStreaming) return;

    const currentAttachments = [...attachments];
    const currentLinks = [...linkPreviews];
    const userMessageId = crypto.randomUUID();

    if (!overrideText) setInput('');
    setAttachments([]);
    setLinkPreviews([]);
    setChatError(null);
    setLastFailedSend(null);

    const optimisticUserMsg: Message = {
      id: userMessageId,
      conversation_id: activeConversationId || 'pending',
      role: 'user',
      content: text,
      attachments: currentAttachments,
      linkPreviews: currentLinks,
      personality_id: activePersonalityId,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    let convId = activeConversationId;
    if (!convId) {
      try {
        convId = await createFreshConversation(text || 'New Conversation', activePersonalityId);
        setMessages((prev) =>
          prev.map((m) => (m.id === userMessageId ? { ...m, conversation_id: convId! } : m))
        );
      } catch (err) {
        setChatError(err instanceof Error ? err.message : 'Could not create conversation.');
        setLastFailedSend({
          conversationId: null,
          userMessageId,
          message: text,
          attachments: currentAttachments,
          linkPreviews: currentLinks,
        });
        return;
      }
    }

    await executeChatStream({
      conversationId: convId,
      userMessageId,
      message: text,
      attachments: currentAttachments,
      linkPreviews: currentLinks,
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
    setShowRecorder(false);
    const userMessageId = crypto.randomUUID();
    const optimisticMsg: Message = {
      id: userMessageId,
      conversation_id: activeConversationId || 'pending',
      role: 'user',
      content: transcript,
      attachments: [upload],
      audio_upload_id: upload.id,
      audio_duration_sec: durationSec,
      linkPreviews: [],
      personality_id: activePersonalityId,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticMsg]);

    let convId = activeConversationId;
    if (!convId) {
      try {
        convId = await createFreshConversation(transcript || 'Voice Message', activePersonalityId);
        setMessages((prev) =>
          prev.map((m) => (m.id === userMessageId ? { ...m, conversation_id: convId! } : m))
        );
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

    await executeChatStream({
      conversationId: convId,
      userMessageId,
      message: transcript,
      attachments: [upload],
      audioUploadId: upload.id,
      audioDurationSec: durationSec,
    });
  };

  const handleEditMessageSubmit = async (msgId: string) => {
    if (!editingMsgText.trim() || isStreaming || !activeConversationId) return;
    const updatedText = editingMsgText.trim();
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

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
  };

  const handleCopyMessage = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedMsgId(id);
    setTimeout(() => setCopiedMsgId((prev) => (prev === id ? null : prev)), 1800);
  };

  const handleSpeakMessage = async (msg: Message) => {
    if (speakingMsgId === msg.id) {
      ttsAudioRef.current?.pause();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      setSpeakingMsgId(null);
      return;
    }
    ttsAudioRef.current?.pause();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeakingMsgId(msg.id);

    try {
      const res = await fetch('/api/audio/tts', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          'X-AMI-Workspace': getWorkspaceId(),
        },
        body: JSON.stringify({
          text: msg.content,
          voiceName: settings.voiceName,
          personalityId: msg.personality_id || activePersonalityId,
        }),
      });
      if (!res.ok) throw new Error('TTS unavailable');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.playbackRate = settings.voiceSpeed;
      audio.volume = settings.voiceVolume;
      ttsAudioRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setSpeakingMsgId(null);
      };
      await audio.play();
    } catch {
      if ('speechSynthesis' in window) {
        const utter = new SpeechSynthesisUtterance(msg.content.replace(/[*_`#]/g, ''));
        utter.rate = settings.voiceSpeed;
        utter.volume = settings.voiceVolume;
        utter.onend = () => setSpeakingMsgId(null);
        window.speechSynthesis.speak(utter);
      } else {
        setSpeakingMsgId(null);
        showToast('Audio playback is unavailable right now.');
      }
    }
  };

  const handleRenameConversation = async (id: string, title: string) => {
    await apiJson(`/api/conversations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
    loadConversations();
  };

  const handleTogglePin = async (id: string, isPinned: boolean) => {
    await apiJson(`/api/conversations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isPinned }),
    });
    loadConversations();
  };

  const handleChangeFolder = async (id: string, folder: string) => {
    await apiJson(`/api/conversations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ folder }),
    });
    loadConversations();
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
    await apiJson(`/api/conversations/${id}`, { method: 'DELETE' });
    if (activeConversationId === id) {
      handleNewChat();
    }
    loadConversations();
    showToast('Conversation deleted.');
  };

  const handleContinueToolInChat = async (prompt: string, result: string, toolName: string) => {
    const convRes = await apiJson<{ conversation: Conversation }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({
        title: `${toolName}: ${prompt.slice(0, 32)}`,
        personalityId: activePersonalityId,
        folder: 'Work',
      }),
    });
    setActiveConversationId(convRes.conversation.id);
    setActiveView('chat');
    await executeChatStream({
      conversationId: convRes.conversation.id,
      message: `I used the ${toolName} with this prompt:\n"${prompt}"\n\nIt produced:\n${result}\n\nLet's refine or build on this together.`,
    });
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
    SUGGESTIONS_BY_PERSONALITY[activePersonalityId] || SUGGESTIONS_BY_PERSONALITY.friendly;

  return (
    <div className="h-screen w-full flex overflow-hidden bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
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
        onSelectConversation={handleSelectConversation}
        onRenameConversation={handleRenameConversation}
        onTogglePin={handleTogglePin}
        onChangeFolder={handleChangeFolder}
        onShareConversation={handleShareConversation}
        onDeleteConversation={handleDeleteConversation}
        onOpenVoiceMode={() => setVoiceModalOpen(true)}
        onOpenSettings={(tab = 'appearance') => setSettingsModal({ open: true, tab })}
        user={user}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* Top Bar (3-zone clean contract) */}
        <header className="h-14 border-b border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-[#0F141F]/90 backdrop-blur-xs px-4 flex items-center justify-between gap-8 shrink-0">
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
            {!sidebarOpen && <AmiLogo size="sm" />}
            {sidebarOpen && (
              <span className="font-display font-semibold text-sm text-slate-800 dark:text-slate-100 truncate">
                {activeView === 'chat'
                  ? conversations.find((c) => c.id === activeConversationId)?.title || "AMI'S AI Chat"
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
              onClick={() => setActiveView('chat')}
              className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'chat' ? 'text-slate-900 dark:text-white underline underline-offset-4' : ''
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

          {/* Zone 3: Primary action + theme */}
          <div className="flex items-center gap-2 shrink-0">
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
            {activeView === 'chat' && activeConversationId ? (
              <button
                type="button"
                onClick={() => handleShareConversation(activeConversationId)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Share</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setVoiceModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Radio className="w-3.5 h-3.5" />
                <span>Voice Live</span>
              </button>
            )}
          </div>
        </header>

        {/* Honest Server API Status Notice (only if key missing) */}
        {status && !status.aiConfigured && (
          <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              Gemini AI backend key is not configured yet. Add GEMINI_API_KEY in Settings &gt; Secrets to enable live AI responses.
            </span>
          </div>
        )}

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
            {/* Scrollable Messages or Welcome Canvas */}
            <div className="flex-1 overflow-y-auto">
              {messages.length === 0 && !isStreaming ? (
                <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-7">
                  {/* Futuristic Hero Showcase */}
                  <motion.section
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, ease: 'easeOut' }}
                    className="relative rounded-3xl overflow-hidden border border-indigo-500/25 bg-gradient-to-br from-[#0A0B1E] via-[#151136] to-[#0D1A3A] text-white shadow-xl"
                  >
                    <div className="grid grid-cols-1 lg:grid-cols-12 items-center">
                      <div className="lg:col-span-7 p-6 sm:p-8 lg:p-10 space-y-4 relative z-10">
                        <div className="flex items-center gap-3">
                          <AmiLogo size="md" showWordmark={false} />
                          <span className="font-display text-xs font-semibold tracking-widest uppercase text-indigo-300">
                            AMI&apos;S AI Platform
                          </span>
                        </div>
                        <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white text-balance">
                          MEET AMI&apos;S AI
                        </h1>
                        <p className="font-display text-base sm:text-lg font-medium text-indigo-200">
                          Your AI. Your Conversations. Your World.
                        </p>
                        <p className="text-sm sm:text-[15px] text-slate-300 leading-relaxed max-w-xl">
                          Explore intelligent conversations, discover different AI personalities, get homework assistance and bring your ideas to life with AMI&apos;S AI.
                        </p>
                        <div className="pt-1 flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              composerTextareaRef.current?.focus();
                              composerTextareaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            }}
                            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white text-xs sm:text-sm font-semibold tracking-wide transition-all shadow-md"
                          >
                            <span>START CHATTING</span>
                            <ArrowUp className="w-4 h-4 rotate-90" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setVoiceModalOpen(true)}
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-indigo-400/30 bg-white/5 hover:bg-white/10 text-indigo-100 text-xs sm:text-sm font-medium transition-colors"
                          >
                            <Radio className="w-4 h-4 text-blue-400" />
                            <span>Voice Mode</span>
                          </button>
                        </div>
                      </div>

                      <div className="lg:col-span-5 relative h-56 sm:h-64 lg:h-full min-h-[240px] overflow-hidden">
                        {!heroImgFailed ? (
                          <motion.img
                            src={heroImgSrc}
                            alt="Glowing neural intelligence network representing AMI'S AI digital conversations and creativity"
                            loading="eager"
                            decoding="async"
                            initial={{ scale: 1.04 }}
                            animate={{ scale: 1 }}
                            transition={{ duration: 0.9, ease: 'easeOut' }}
                            onError={() => {
                              const fallbackUrl =
                                'https://live.staticflickr.com/65535/54273070378_b1fb205c1a_b.jpg';
                              if (heroImgSrc !== fallbackUrl) {
                                setHeroImgSrc(fallbackUrl);
                              } else {
                                setHeroImgFailed(true);
                              }
                            }}
                            className="w-full h-full object-cover object-center"
                          />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-violet-900/60 via-indigo-900/70 to-blue-900/80 flex items-center justify-center">
                            <Sparkles className="w-12 h-12 text-indigo-300 opacity-80" />
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t lg:bg-gradient-to-r from-[#0A0B1E] via-[#0A0B1E]/35 to-transparent pointer-events-none" />
                      </div>
                    </div>
                  </motion.section>

                  {/* Welcome Greeting & Personality Alert */}
                  <div className="text-center max-w-2xl mx-auto">
                    <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
                      {MAIN_WELCOME_GREETING}
                    </p>
                  </div>

                  {/* Personality-Aware Welcome Alert Bubble (New Chats Only, Never Saved) */}
                  <motion.div
                    key={activePersonalityId}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.28, ease: 'easeOut' }}
                    className="max-w-2xl mx-auto rounded-2xl border border-blue-200/80 dark:border-blue-800/60 bg-gradient-to-br from-blue-50/90 via-indigo-50/70 to-violet-50/80 dark:from-blue-950/40 dark:via-indigo-950/30 dark:to-violet-950/30 p-4 sm:p-5 shadow-xs"
                  >
                    <div className="flex items-start gap-3.5">
                      <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                        <Sparkles className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-xs font-semibold text-blue-700 dark:text-blue-300">
                            {activePersonality.name} · Welcome
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            Ready to chat &amp; help with homework
                          </span>
                        </div>
                        <p className="text-sm sm:text-[15px] font-medium text-slate-800 dark:text-slate-100 leading-relaxed">
                          {getPersonalityGreeting(activePersonalityId, customPersonalityPrompt)}
                        </p>
                      </div>
                    </div>
                  </motion.div>

                  {/* Personality Selector Strip */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        AI Personality Mode
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Active: <strong className="text-slate-900 dark:text-white">{activePersonality.name}</strong>
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {personalities.map((p) => {
                        const selected = p.id === activePersonalityId;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handlePersonalitySelect(p.id)}
                            className={`p-2.5 rounded-xl border text-left transition-colors ${
                              selected
                                ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-200'
                                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                            }`}
                          >
                            <p className="text-xs font-semibold truncate">{p.name}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                              {p.tagline}
                            </p>
                          </button>
                        );
                      })}
                    </div>

                    {(activePersonalityId === 'custom' || showCustomEditor) && (
                      <div className="p-3.5 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-slate-900 space-y-2">
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                          Describe your Custom AI Personality
                        </label>
                        <textarea
                          rows={2}
                          value={customPersonalityPrompt}
                          onChange={(e) => {
                            setCustomPersonalityPrompt(e.target.value);
                            handleUpdateSettings({ customPersonalityPrompt: e.target.value });
                          }}
                          placeholder="e.g., Speak like a sharp tech founder who uses punchy metaphors and gives actionable next steps..."
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                    )}
                  </div>

                  {/* Suggested Prompts */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {currentSuggestions.map((prompt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSendMessage(prompt)}
                        className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-400 dark:hover:border-blue-700 text-left transition-colors group"
                      >
                        <p className="text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                          {prompt}
                        </p>
                      </button>
                    ))}
                  </div>

                  {/* Quick-Access Tools & Recent Chats */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                          <Wrench className="w-4 h-4 text-blue-600" />
                          <span>Quick-Access AI Tools</span>
                        </h3>
                        <button
                          type="button"
                          onClick={() => setActiveView('tools')}
                          className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          View All
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {tools.slice(0, 4).map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setActiveView('tools')}
                            className="p-2.5 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 hover:border-slate-300 dark:hover:border-slate-700 text-left transition-colors"
                          >
                            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                              {t.name}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">{t.category}</p>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                          Recent Conversations
                        </h3>
                        {usage && (
                          <span className="text-[11px] font-mono tabular-nums text-slate-500">
                            {usage.usedToday}/{usage.dailyLimit} today
                          </span>
                        )}
                      </div>
                      {conversations.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400 py-5 text-center">
                          Start your first conversation below to save it here.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {conversations.slice(0, 4).map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => handleSelectConversation(c.id)}
                              className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-slate-50/70 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 text-left transition-colors"
                            >
                              <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                                {c.title}
                              </span>
                              <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                                {c.updated_at.slice(5, 10)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-6">
                  {/* Active Personality Switcher Strip inside Chat */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/70 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-blue-600" />
                      <label className="text-xs text-slate-500 dark:text-slate-400">Personality:</label>
                      <select
                        value={activePersonalityId}
                        onChange={(e) => handlePersonalitySelect(e.target.value)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white"
                      >
                        {personalities.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    {usage && (
                      <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {usage.usedToday}/{usage.dailyLimit} daily messages
                      </span>
                    )}
                  </div>

                  {/* Message Thread */}
                  {messages.map((msg) => {
                    const isUser = msg.role === 'user';
                    const isEditing = editingMsgId === msg.id;

                    return (
                      <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                        <div
                          className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3.5 ${
                            isUser
                              ? 'bg-blue-600 text-white'
                              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {/* Attachments */}
                          {msg.attachments && msg.attachments.length > 0 && (
                            <div className="space-y-2 mb-2.5">
                              {msg.attachments.map((att) => (
                                <div key={att.id}>
                                  {att.kind === 'image' ? (
                                    <img
                                      src={att.url}
                                      alt={att.originalName}
                                      className="max-h-64 rounded-xl border border-black/10 object-contain bg-black/5"
                                    />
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
                                    <button
                                      type="button"
                                      onClick={() => handleSpeakMessage(msg)}
                                      title={speakingMsgId === msg.id ? 'Stop speaking' : 'Listen to response'}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
                                    >
                                      {speakingMsgId === msg.id ? (
                                        <VolumeX className="w-3.5 h-3.5 text-blue-600" />
                                      ) : (
                                        <Volume2 className="w-3.5 h-3.5" />
                                      )}
                                    </button>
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

                  {/* Streaming Assistant Message */}
                  {isStreaming && (
                    <div className="flex flex-col items-start">
                      <div className="max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                        {streamingText ? (
                          <MarkdownRenderer content={streamingText} />
                        ) : (
                          <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                            <RefreshCw className="w-4 h-4 animate-spin text-blue-600" />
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

            {/* Bottom Composer */}
            <div className="border-t border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-[#0F141F]/95 px-4 py-3.5 shrink-0">
              <div className="max-w-3xl mx-auto space-y-2.5">
                {/* Pending Attachments */}
                {attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {attachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      >
                        {att.kind === 'image' ? (
                          <img src={att.url} alt={att.originalName} className="w-6 h-6 rounded object-cover" />
                        ) : (
                          <FileText className="w-4 h-4 text-blue-600" />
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

                {/* Pending Link Previews */}
                {linkPreviews.length > 0 && (
                  <div className="space-y-2">
                    {linkPreviews.map((lp, idx) => (
                      <LinkPreviewCard
                        key={idx}
                        preview={lp}
                        compact
                        onRemove={() => setLinkPreviews((prev) => prev.filter((_, i) => i !== idx))}
                      />
                    ))}
                  </div>
                )}

                {/* Inline Link Preview Input Bar */}
                {showLinkInput && (
                  <form
                    onSubmit={handleFetchLinkPreview}
                    className="flex flex-col sm:flex-row gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80"
                  >
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <Globe className="w-4 h-4 text-slate-400 shrink-0 ml-1" />
                      <input
                        type="text"
                        value={linkUrlInput}
                        onChange={(e) => {
                          setLinkUrlInput(e.target.value);
                          setLinkError(null);
                        }}
                        placeholder="Paste website URL (e.g. https://example.com)..."
                        className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="submit"
                        disabled={linkLoading || !linkUrlInput.trim()}
                        className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50"
                      >
                        {linkLoading ? 'Fetching...' : 'Attach Preview'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowLinkInput(false);
                          setLinkError(null);
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    {linkError && (
                      <p className="text-xs text-rose-600 dark:text-rose-400 sm:col-span-2">{linkError}</p>
                    )}
                  </form>
                )}

                {/* Voice Recorder Mode OR Text Composer */}
                {showRecorder ? (
                  <VoiceRecorder
                    onSendAudio={handleSendAudioMessage}
                    onCancel={() => setShowRecorder(false)}
                  />
                ) : (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-2 focus-within:ring-2 focus-within:ring-blue-500/30 transition-shadow">
                    <textarea
                      ref={composerTextareaRef}
                      rows={messages.length === 0 ? 3 : 2}
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (settings.enterToSend && e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSendMessage();
                        }
                      }}
                      placeholder={`Message ${activePersonality.name}... (paste URLs, upload files, or record voice)`}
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
                          title="Attach images, PDFs, or documents"
                          className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                        >
                          <Paperclip className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowLinkInput((v) => !v)}
                          title="Fetch website link preview"
                          className={`p-2 rounded-xl transition-colors ${
                            showLinkInput
                              ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-600'
                              : 'text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Link2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowRecorder(true)}
                          title="Record voice message"
                          className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                        >
                          <Mic className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setVoiceModalOpen(true)}
                          title="Real-time voice conversation"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                        >
                          <Radio className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Live Voice</span>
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
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium transition-colors"
                          >
                            <Square className="w-3.5 h-3.5 fill-current" />
                            <span>Stop</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSendMessage()}
                            disabled={
                              (!input.trim() && attachments.length === 0 && linkPreviews.length === 0) ||
                              uploadingFile
                            }
                            title="Send message"
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors disabled:opacity-40"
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

      {/* Real-Time Voice Conversation Modal */}
      <VoiceConversationModal
        isOpen={voiceModalOpen}
        onClose={() => setVoiceModalOpen(false)}
        conversationId={activeConversationId}
        onConversationCreated={(id) => {
          setActiveConversationId(id);
          handleSelectConversation(id);
          loadConversations();
        }}
        personality={activePersonality}
        customPersonalityPrompt={customPersonalityPrompt}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
      />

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

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
