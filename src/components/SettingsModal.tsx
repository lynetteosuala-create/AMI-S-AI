import {
  Bell,
  Download,
  Globe,
  Lock,
  Moon,
  Palette,
  Shield,
  Sparkles,
  Sun,
  Trash2,
  User as UserIcon,
  Volume2,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiJson, setSessionToken } from '../lib/api.ts';
import { playInteractionSound, setSoundPreferences } from '../lib/sounds.ts';
import type { Personality, User, UserSettings } from '../types.ts';

interface SettingsModalProps {
  isOpen: boolean;
  initialTab?: 'appearance' | 'personality' | 'voice' | 'chat' | 'privacy' | 'account';
  onClose: () => void;
  settings: UserSettings;
  onUpdateSettings: (partial: Partial<UserSettings>) => Promise<void>;
  personalities: Personality[];
  user: User | null;
  onUserChange: (user: User | null) => void;
  onHistoryCleared: () => void;
  allowRegistration: boolean;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  initialTab = 'appearance',
  onClose,
  settings,
  onUpdateSettings,
  personalities,
  user,
  onUserChange,
  onHistoryCleared,
  allowRegistration,
}) => {
  const [tab, setTab] = useState(initialTab);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Account management states
  const [profileName, setProfileName] = useState(user?.name || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setAuthError(null);
      setAuthMessage(null);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    setProfileName(user?.name || '');
  }, [user]);

  if (!isOpen) return null;

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthMessage(null);
    setBusy(true);
    try {
      const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body =
        authMode === 'login'
          ? { email: authEmail, password: authPassword }
          : { name: authName, email: authEmail, password: authPassword };
      const res = await apiJson<{ user: User; token?: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (res.token) setSessionToken(res.token);
      onUserChange(res.user);
      setProfileName(res.user.name);
      setAuthPassword('');
      setAuthMessage(authMode === 'login' ? 'Signed in successfully.' : 'Account created and signed in.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    try {
      await apiJson('/api/auth/logout', { method: 'POST' });
      setSessionToken(null);
      onUserChange(null);
      setAuthMessage('Signed out.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthMessage(null);
    setBusy(true);
    try {
      const res = await apiJson<{ user: User }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ name: profileName }),
      });
      onUserChange(res.user);
      setAuthMessage('Profile name updated.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthMessage(null);
    setBusy(true);
    try {
      await apiJson('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setAuthMessage('Security password updated.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setBusy(true);
    try {
      await apiJson('/api/auth/account', {
        method: 'DELETE',
        body: JSON.stringify({ password: deletePassword }),
      });
      setSessionToken(null);
      onUserChange(null);
      onHistoryCleared();
      setDeletePassword('');
      setAuthMessage('Account and associated data permanently deleted.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not delete account.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportData = async () => {
    const data = await apiJson<Record<string, unknown>>('/api/settings/export');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `amis-ai-history-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleClearHistory = async () => {
    await apiJson('/api/settings/history', { method: 'DELETE' });
    onHistoryCleared();
    setConfirmClearHistory(false);
    setAuthMessage('All conversation history cleared.');
  };

  const navItems: Array<{ id: typeof tab; label: string; icon: React.ReactNode }> = [
    { id: 'appearance', label: 'Appearance', icon: <Palette className="w-4 h-4" /> },
    { id: 'personality', label: 'AI Personality', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'voice', label: 'Voice & Audio', icon: <Volume2 className="w-4 h-4" /> },
    { id: 'chat', label: 'Language & Chat', icon: <Globe className="w-4 h-4" /> },
    { id: 'privacy', label: 'Privacy & Data', icon: <Shield className="w-4 h-4" /> },
    { id: 'account', label: 'Account & Security', icon: <Lock className="w-4 h-4" /> },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-4xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col md:flex-row max-h-[88vh]">
        {/* Left Navigation */}
        <div className="w-full md:w-60 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/40 p-4 shrink-0">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">Settings</h2>
            <button
              type="button"
              onClick={onClose}
              className="md:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <nav className="flex md:flex-col gap-1 overflow-x-auto pb-1 md:pb-0">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setAuthError(null);
                  setAuthMessage(null);
                }}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  tab === item.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        {/* Right Panel */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              {navItems.find((i) => i.id === tab)?.label}
            </h3>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {authMessage && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-700 dark:text-emerald-200">
                {authMessage}
              </div>
            )}
            {authError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-sm text-rose-700 dark:text-rose-200">
                {authError}
              </div>
            )}

            {tab === 'appearance' && (
              <div className="space-y-4">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Theme Mode</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Changes take effect immediately across the entire workspace.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ theme: 'light' })}
                    className={`flex items-center gap-3 p-4 rounded-xl border text-left transition-colors ${
                      settings.theme === 'light'
                        ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <Sun className="w-5 h-5 text-amber-500" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">Light Mode</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Clean porcelain surface</p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ theme: 'dark' })}
                    className={`flex items-center gap-3 p-4 rounded-xl border text-left transition-colors ${
                      settings.theme === 'dark'
                        ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <Moon className="w-5 h-5 text-sky-400" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">Dark Mode</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Deep obsidian slate</p>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {tab === 'personality' && (
              <div className="space-y-5">
                <div>
                  <label className="block text-sm font-semibold text-slate-900 dark:text-white mb-2">
                    Default AI Personality
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {personalities.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onUpdateSettings({ defaultPersonalityId: p.id })}
                        className={`p-3.5 rounded-xl border text-left transition-colors ${
                          settings.defaultPersonalityId === p.id
                            ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">{p.name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{p.tagline}</p>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-900 dark:text-white mb-1">
                    Custom Personality Instructions
                  </label>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                    Used when Custom Personality is active (or appended as style guidance).
                  </p>
                  <textarea
                    rows={4}
                    value={settings.customPersonalityPrompt}
                    onChange={(e) => onUpdateSettings({ customPersonalityPrompt: e.target.value })}
                    placeholder="Example: Speak like a sharp startup mentor from London who uses crisp bullet points and occasional dry British wit..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            )}

            {tab === 'voice' && (
              <div className="space-y-5">
                <div>
                  <label className="block text-sm font-semibold text-slate-900 dark:text-white mb-1.5">
                    AI Voice Selection
                  </label>
                  <select
                    value={settings.voiceName}
                    onChange={(e) =>
                      onUpdateSettings({ voiceName: e.target.value as UserSettings['voiceName'] })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="Kore">Kore — Balanced & Warm</option>
                    <option value="Puck">Puck — Bright & Expressive</option>
                    <option value="Charon">Charon — Deep & Calm</option>
                    <option value="Fenrir">Fenrir — Crisp & Authoritative</option>
                    <option value="Zephyr">Zephyr — Gentle & Airy</option>
                  </select>
                </div>

                <div>
                  <div className="flex justify-between text-sm font-medium text-slate-900 dark:text-white mb-1.5">
                    <span>Playback Speed</span>
                    <span className="font-mono tabular-nums">{settings.voiceSpeed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min="0.7"
                    max="1.5"
                    step="0.05"
                    value={settings.voiceSpeed}
                    onChange={(e) => onUpdateSettings({ voiceSpeed: Number(e.target.value) })}
                    className="w-full accent-blue-600"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-sm font-medium text-slate-900 dark:text-white mb-1.5">
                    <span>Voice Volume</span>
                    <span className="font-mono tabular-nums">{Math.round(settings.voiceVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={settings.voiceVolume}
                    onChange={(e) => onUpdateSettings({ voiceVolume: Number(e.target.value) })}
                    className="w-full accent-blue-600"
                  />
                </div>

                <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">
                      Auto-speak AI replies in Voice Mode
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Automatically synthesize spoken audio responses during voice sessions.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.autoSpeakVoice}
                    onChange={(e) => onUpdateSettings({ autoSpeakVoice: e.target.checked })}
                    className="w-4 h-4 accent-blue-600"
                  />
                </label>

                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        Relaxing Pop &amp; Interaction Sounds
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Soft water-drop pops on button clicks and gentle chimes for replies.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.soundEnabled}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setSoundPreferences(next, settings.soundVolume);
                        onUpdateSettings({ soundEnabled: next });
                        if (next) playInteractionSound('pop', true);
                      }}
                      className="w-4 h-4 accent-sky-600 cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-sm font-medium text-slate-900 dark:text-white mb-1.5">
                      <span>Interaction Sound Volume</span>
                      <span className="font-mono tabular-nums">{Math.round(settings.soundVolume * 100)}%</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={settings.soundVolume}
                        onChange={(e) => {
                          const vol = Number(e.target.value);
                          setSoundPreferences(settings.soundEnabled, vol);
                          onUpdateSettings({ soundVolume: vol });
                        }}
                        className="flex-1 accent-sky-600"
                      />
                      <button
                        type="button"
                        data-sound="none"
                        onClick={() => playInteractionSound('send', true)}
                        className="px-3 py-1.5 rounded-lg border border-sky-200 dark:border-slate-700 bg-sky-50 dark:bg-slate-800 text-xs font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-slate-700 transition-colors shrink-0"
                      >
                        Test Pop
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tab === 'chat' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-semibold text-slate-900 dark:text-white mb-1.5">
                    Preferred AI Response Language
                  </label>
                  <select
                    value={settings.language}
                    onChange={(e) => onUpdateSettings({ language: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="en">English</option>
                    <option value="es">Spanish (Español)</option>
                    <option value="fr">French (Français)</option>
                    <option value="de">German (Deutsch)</option>
                    <option value="pt">Portuguese (Português)</option>
                    <option value="ja">Japanese (日本語)</option>
                    <option value="yo">Yoruba (Èdè Yorùbá)</option>
                    <option value="ig">Igbo (Asụsụ Igbo)</option>
                  </select>
                </div>

                <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">
                      Stream AI Responses Live
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Display tokens progressively as AMI&apos;S AI writes.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.streamResponses}
                    onChange={(e) => onUpdateSettings({ streamResponses: e.target.checked })}
                    className="w-4 h-4 accent-blue-600"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">
                      Press Enter to Send
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Use Shift+Enter for new lines when enabled.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.enterToSend}
                    onChange={(e) => onUpdateSettings({ enterToSend: e.target.checked })}
                    className="w-4 h-4 accent-blue-600"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <div className="flex items-center gap-2.5">
                    <Bell className="w-4 h-4 text-slate-500" />
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-white">
                        Completion & Status Notifications
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Show subtle in-app toast alerts for saves, exports, and errors.
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.notificationsEnabled}
                    onChange={(e) => onUpdateSettings({ notificationsEnabled: e.target.checked })}
                    className="w-4 h-4 accent-blue-600"
                  />
                </label>
              </div>
            )}

            {tab === 'privacy' && (
              <div className="space-y-4">
                <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">
                      Save Conversation History
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Store your conversations in the database so you can revisit and search them anytime.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.saveHistory}
                    onChange={(e) => onUpdateSettings({ saveHistory: e.target.checked })}
                    className="w-4 h-4 accent-blue-600"
                  />
                </label>

                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">Export All Data</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Download a complete JSON archive of your conversations and messages.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportData}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                  >
                    <Download className="w-4 h-4" />
                    <span>Export JSON</span>
                  </button>
                </div>

                <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-rose-800 dark:text-rose-200">Clear Chat History</p>
                    <p className="text-xs text-rose-600 dark:text-rose-300/80">
                      Permanently delete all conversations in your current workspace.
                    </p>
                  </div>
                  {!confirmClearHistory ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClearHistory(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear All</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmClearHistory(false)}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleClearHistory}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-600 text-white hover:bg-rose-700"
                      >
                        Confirm Delete
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'account' && (
              <div className="space-y-6">
                {!user ? (
                  <form onSubmit={handleAuthSubmit} className="space-y-4 max-w-md">
                    <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setAuthMode('login')}
                        className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                          authMode === 'login'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Sign In
                      </button>
                      {allowRegistration && (
                        <button
                          type="button"
                          onClick={() => setAuthMode('register')}
                          className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                            authMode === 'register'
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          Create Account
                        </button>
                      )}
                    </div>

                    {authMode === 'register' && (
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Full Name
                        </label>
                        <input
                          type="text"
                          required
                          value={authName}
                          onChange={(e) => setAuthName(e.target.value)}
                          placeholder="Alex Rivera"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Email Address
                      </label>
                      <input
                        type="email"
                        required
                        value={authEmail}
                        onChange={(e) => setAuthEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Security Password
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        placeholder="Minimum 8 characters"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors disabled:opacity-50"
                    >
                      {busy
                        ? 'Please wait...'
                        : authMode === 'login'
                          ? 'Sign In Securely'
                          : 'Create Account'}
                    </button>
                  </form>
                ) : (
                  <div className="space-y-6">
                    <div className="flex items-center justify-between p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center font-semibold">
                          {user.name.slice(0, 1).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-slate-900 dark:text-white">{user.name}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {user.email} · {user.role === 'admin' ? 'Administrator' : 'Member'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleLogout}
                        disabled={busy}
                        className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Sign Out
                      </button>
                    </div>

                    <form onSubmit={handleUpdateProfile} className="space-y-3">
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                        <UserIcon className="w-4 h-4" />
                        <span>Profile Details</span>
                      </h4>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={profileName}
                          onChange={(e) => setProfileName(e.target.value)}
                          className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                        />
                        <button
                          type="submit"
                          disabled={busy}
                          className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium"
                        >
                          Save Name
                        </button>
                      </div>
                    </form>

                    <form onSubmit={handleChangePassword} className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                        <Lock className="w-4 h-4" />
                        <span>Change Security Password</span>
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="password"
                          required
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          placeholder="Current password"
                          className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                        />
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="New password (8+ chars)"
                          className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
                      >
                        Update Password
                      </button>
                    </form>

                    <form
                      onSubmit={handleDeleteAccount}
                      className="space-y-3 pt-4 border-t border-rose-200 dark:border-rose-900/50"
                    >
                      <h4 className="text-sm font-semibold text-rose-700 dark:text-rose-300">
                        Delete Account Permanently
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Enter your password to permanently erase your account, chats, and uploaded files.
                      </p>
                      <div className="flex gap-2">
                        <input
                          type="password"
                          required
                          value={deletePassword}
                          onChange={(e) => setDeletePassword(e.target.value)}
                          placeholder="Verify your password"
                          className="flex-1 px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-900 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                        />
                        <button
                          type="submit"
                          disabled={busy}
                          className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium shrink-0"
                        >
                          Delete Account
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
