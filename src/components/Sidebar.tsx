import {
  Check,
  CreditCard,
  Folder,
  MessageSquare,
  PanelLeftClose,
  Pencil,
  Pin,
  Plus,
  Search,
  Settings,
  Share2,
  Shield,
  Trash2,
  User as UserIcon,
  Wrench,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import type { Conversation, User } from '../types.ts';
import { AmiLogo } from './AmiLogo.tsx';

export type WorkspaceView = 'chat' | 'tools' | 'billing' | 'admin';

interface SidebarProps {
  isOpen: boolean;
  onCloseMobile: () => void;
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  folderFilter: string;
  onFolderFilterChange: (folder: string) => void;
  onNewChat: () => void;
  onGoHome: () => void;
  onSelectConversation: (id: string) => void;
  onRenameConversation: (id: string, title: string) => void;
  onTogglePin: (id: string, isPinned: boolean) => void;
  onChangeFolder: (id: string, folder: string) => void;
  onShareConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onOpenSettings: (tab?: 'appearance' | 'account') => void;
  user: User | null;
}

const FOLDERS = ['All', 'General', 'Work', 'Creative', 'Study'];

function formatHistoryDate(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfItem = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfItem) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) {
    return `Today · ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  }
  if (diffDays === 1) return 'Yesterday';
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onCloseMobile,
  activeView,
  onSelectView,
  conversations,
  activeConversationId,
  searchQuery,
  onSearchChange,
  folderFilter,
  onFolderFilterChange,
  onNewChat,
  onGoHome,
  onSelectConversation,
  onRenameConversation,
  onTogglePin,
  onChangeFolder,
  onShareConversation,
  onDeleteConversation,
  onOpenSettings,
  user,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [folderMenuId, setFolderMenuId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const pinned = conversations.filter((c) => c.is_pinned === 1);
  const recent = conversations.filter((c) => c.is_pinned !== 1);

  const startRename = (c: Conversation, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDeleteId(null);
    setEditingId(c.id);
    setEditTitle(c.title);
  };

  const commitRename = (id: string) => {
    if (editTitle.trim()) {
      onRenameConversation(id, editTitle.trim());
    }
    setEditingId(null);
  };

  const renderConvItem = (c: Conversation) => {
    const isActive = activeView === 'chat' && activeConversationId === c.id;
    const isEditing = editingId === c.id;
    const isConfirmingDelete = confirmDeleteId === c.id;
    const dateLabel = formatHistoryDate(c.updated_at || c.created_at);

    return (
      <div
        key={c.id}
        onClick={() => {
          if (!isEditing && !isConfirmingDelete) {
            onSelectConversation(c.id);
            onCloseMobile();
          }
        }}
        className={`group relative rounded-xl px-2.5 py-2 cursor-pointer transition-all ${
          isActive
            ? 'bg-gradient-to-r from-sky-500/15 via-violet-500/10 to-pink-500/15 text-sky-800 dark:text-sky-200 ring-1 ring-sky-200/80 dark:ring-sky-700/50'
            : 'text-slate-700 dark:text-slate-300 hover:bg-gradient-to-r hover:from-sky-50 hover:to-pink-50/70 dark:hover:bg-slate-800/70'
        }`}
      >
        {isEditing ? (
          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            <input
              type="text"
              autoFocus
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename(c.id);
                if (e.key === 'Escape') setEditingId(null);
              }}
              className="flex-1 min-w-0 px-2 py-1 rounded-md text-xs bg-white dark:bg-slate-900 border border-blue-500 text-slate-900 dark:text-white focus:outline-none"
            />
            <button
              type="button"
              onClick={() => commitRename(c.id)}
              title="Save title"
              className="p-1 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setEditingId(null)}
              title="Cancel rename"
              className="p-1 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : isConfirmingDelete ? (
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center justify-between gap-2 py-0.5"
          >
            <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 truncate">
              Delete this chat?
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteId(null);
                  onDeleteConversation(c.id);
                }}
                className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-medium"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-medium"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                {c.is_pinned === 1 && <Pin className="w-3 h-3 text-blue-600 shrink-0" />}
                <p className="text-[13px] font-medium truncate">{c.title}</p>
              </div>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate mt-0.5">
                {dateLabel}
                {c.folder && c.folder !== 'General' ? ` · ${c.folder}` : ''}
              </p>
            </div>
            <div
              className={`${
                isActive ? 'flex' : 'hidden group-hover:flex'
              } items-center gap-0.5 shrink-0`}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={(e) => startRename(c, e)}
                title="Rename"
                className="p-1 rounded hover:bg-slate-300/60 dark:hover:bg-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onTogglePin(c.id, c.is_pinned !== 1)}
                title={c.is_pinned === 1 ? 'Unpin' : 'Pin'}
                className="p-1 rounded hover:bg-slate-300/60 dark:hover:bg-slate-700 text-slate-500 hover:text-blue-600"
              >
                <Pin className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setFolderMenuId(folderMenuId === c.id ? null : c.id)}
                title="Move to folder"
                className="p-1 rounded hover:bg-slate-300/60 dark:hover:bg-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <Folder className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onShareConversation(c.id)}
                title="Share conversation"
                className="p-1 rounded hover:bg-slate-300/60 dark:hover:bg-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <Share2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setFolderMenuId(null);
                  setConfirmDeleteId(c.id);
                }}
                title="Delete"
                className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-950/60 text-slate-500 hover:text-rose-600"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {folderMenuId === c.id && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="mt-2 p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex flex-wrap gap-1"
          >
            {FOLDERS.filter((f) => f !== 'All').map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => {
                  onChangeFolder(c.id, f);
                  setFolderMenuId(null);
                }}
                className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                  c.folder === f
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-xs lg:hidden"
        />
      )}

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-72 border-r border-sky-200/70 dark:border-slate-800 bg-gradient-to-b from-white via-[#F4F9FF] to-[#FFF5FA] dark:from-[#0F141F] dark:via-[#111726] dark:to-[#0F141F] flex flex-col transition-transform duration-200 ease-out shrink-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full lg:hidden'
        }`}
      >
        {/* Top Brand Row */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-sky-100/80 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              onGoHome();
              onCloseMobile();
            }}
            className="text-left"
            title="Return to AMI'S AI home"
          >
            <AmiLogo size="sm" />
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            title="Collapse sidebar"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-sky-50 dark:hover:bg-slate-800"
          >
            <PanelLeftClose className="w-4 h-4 hidden lg:block" />
            <X className="w-4 h-4 lg:hidden" />
          </button>
        </div>

        {/* New Chat + Search */}
        <div className="p-3 space-y-2.5 border-b border-sky-100/80 dark:border-slate-800/80">
          <button
            type="button"
            onClick={() => {
              onSelectView('chat');
              onNewChat();
              onCloseMobile();
            }}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-violet-500 to-pink-500 hover:from-sky-600 hover:via-violet-600 hover:to-pink-600 text-white text-sm font-semibold transition-all shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>New Chat</span>
          </button>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search titles & messages..."
              className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                title="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {FOLDERS.map((folder) => (
              <button
                key={folder}
                type="button"
                onClick={() => onFolderFilterChange(folder)}
                className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  folderFilter === folder
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                {folder}
              </button>
            ))}
          </div>
        </div>

        {/* Chat History List */}
        <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-3">
          <div className="px-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Chat History
            </span>
          </div>
          {conversations.length === 0 ? (
            <div className="px-3 py-8 text-center">
              <MessageSquare className="w-6 h-6 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {searchQuery ? 'No matching chats found.' : 'Your conversations will appear here.'}
              </p>
            </div>
          ) : (
            <>
              {pinned.length > 0 && (
                <div className="space-y-1">
                  <p className="px-2.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                    Pinned
                  </p>
                  {pinned.map(renderConvItem)}
                </div>
              )}
              {recent.length > 0 && (
                <div className="space-y-1">
                  {pinned.length > 0 && (
                    <p className="px-2.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                      Recent
                    </p>
                  )}
                  {recent.map(renderConvItem)}
                </div>
              )}
            </>
          )}
        </div>

        {/* Workspace Navigation */}
        <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 space-y-1">
          <button
            type="button"
            onClick={() => {
              onSelectView('tools');
              onCloseMobile();
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
              activeView === 'tools'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            <Wrench className="w-4 h-4" />
            <span>AI Tools Studio</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectView('billing');
              onCloseMobile();
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
              activeView === 'billing'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            <CreditCard className="w-4 h-4" />
            <span>Usage &amp; Plans</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenSettings('appearance');
              onCloseMobile();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
          >
            <Settings className="w-4 h-4" />
            <span>Settings</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectView('admin');
              onCloseMobile();
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
              activeView === 'admin'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            <Shield className="w-4 h-4" />
            <span>Admin Console</span>
          </button>
        </div>

        {/* Account Trigger */}
        <div className="p-2.5 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              onOpenSettings('account');
              onCloseMobile();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors text-left"
          >
            <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-sky-500 via-teal-400 to-pink-500 text-white flex items-center justify-center text-xs font-semibold shrink-0 shadow-xs">
              {user ? user.name.slice(0, 1).toUpperCase() : <UserIcon className="w-4 h-4" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {user ? user.name : 'Sign In / Create Account'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {user ? user.email : 'Sync chats across devices'}
              </p>
            </div>
          </button>
        </div>
      </aside>
    </>
  );
};
