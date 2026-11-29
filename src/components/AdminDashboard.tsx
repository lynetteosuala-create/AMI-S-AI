import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  CreditCard,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  Users,
  Wrench,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiJson, setSessionToken } from '../lib/api.ts';
import type { Personality, PricingPlan, ToolItem, User } from '../types.ts';

interface AdminDashboardProps {
  user: User | null;
  hasAdmin: boolean;
  adminPasscodeConfigured: boolean;
  onUserUpdated: (user: User) => void;
  onPlatformUpdated: () => void;
  onOpenSignIn: () => void;
}

type AdminTab = 'analytics' | 'users' | 'personalities' | 'tools' | 'models' | 'pricing' | 'errors';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  user,
  hasAdmin,
  adminPasscodeConfigured,
  onUserUpdated,
  onPlatformUpdated,
  onOpenSignIn,
}) => {
  const [tab, setTab] = useState<AdminTab>('analytics');
  const [claimName, setClaimName] = useState('Platform Owner');
  const [claimEmail, setClaimEmail] = useState('');
  const [claimPassword, setClaimPassword] = useState('');
  const [passcode, setPasscode] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Admin data states
  const [overview, setOverview] = useState<{
    metrics: { usersCount: number; activeUsers: number; convCount: number; msgCount: number; uploadCount: number };
    dailyActivity: Array<{ day: string; count: number }>;
    topTools: Array<{ id: string; name: string; category: string; usage_count: number; is_enabled: number }>;
    personalityUsage: Array<{ personality_id: string; count: number }>;
    recentErrors: Array<{ id: string; source: string; message: string; details: string; created_at: string }>;
  } | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [personalities, setPersonalities] = useState<Personality[]>([]);
  const [tools, setTools] = useState<ToolItem[]>([]);
  const [plans, setPlans] = useState<PricingPlan[]>([]);
  const [config, setConfig] = useState<Record<string, string>>({});
  const [aiConfigured, setAiConfigured] = useState(false);

  // New personality modal state
  const [newPersName, setNewPersName] = useState('');
  const [newPersTagline, setNewPersTagline] = useState('');
  const [newPersPrompt, setNewPersPrompt] = useState('');

  const isAdmin = user?.role === 'admin';

  const loadAllAdminData = async () => {
    if (!isAdmin) return;
    try {
      const [ov, us, ps, ts, pl, cf] = await Promise.all([
        apiJson<typeof overview>('/api/admin/overview'),
        apiJson<{ users: User[] }>('/api/admin/users'),
        apiJson<{ personalities: Personality[] }>('/api/admin/personalities'),
        apiJson<{ tools: ToolItem[] }>('/api/admin/tools'),
        apiJson<{ plans: PricingPlan[] }>('/api/admin/plans'),
        apiJson<{ config: Record<string, string>; aiConfigured: boolean }>('/api/admin/config'),
      ]);
      setOverview(ov);
      setUsers(us.users);
      setPersonalities(ps.personalities);
      setTools(ts.tools);
      setPlans(pl.plans);
      setConfig(cf.config);
      setAiConfigured(cf.aiConfigured);
    } catch (err) {
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load admin console.' });
    }
  };

  useEffect(() => {
    if (isAdmin) {
      loadAllAdminData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    try {
      const res = await apiJson<{ user: User; token?: string }>('/api/auth/claim-admin', {
        method: 'POST',
        body: JSON.stringify({
          passcode: passcode || undefined,
          name: claimName,
          email: claimEmail,
          password: claimPassword,
        }),
      });
      if (res.token) setSessionToken(res.token);
      onUserUpdated(res.user);
      setStatusMsg({ type: 'ok', text: 'Administrator access activated.' });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'Verification failed.' });
    }
  };

  const handleUserPatch = async (id: string, body: Record<string, unknown>) => {
    setStatusMsg(null);
    try {
      const res = await apiJson<{ user: User }>(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setUsers((prev) => prev.map((u) => (u.id === id ? res.user : u)));
      setStatusMsg({ type: 'ok', text: 'User updated.' });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    try {
      const res = await apiJson<{ config: Record<string, string> }>('/api/admin/config', {
        method: 'PUT',
        body: JSON.stringify({ config }),
      });
      setConfig(res.config);
      onPlatformUpdated();
      setStatusMsg({ type: 'ok', text: 'Platform configuration saved.' });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save configuration.' });
    }
  };

  const handleUpdatePersonality = async (
    p: Personality,
    updates: Omit<Partial<Personality>, 'is_enabled'> & { is_enabled?: boolean }
  ) => {
    try {
      const res = await apiJson<{ personality: Personality }>(`/api/admin/personalities/${p.id}`, {
        method: 'PUT',
        body: JSON.stringify(updates),
      });
      setPersonalities((prev) => prev.map((item) => (item.id === p.id ? res.personality : item)));
      onPlatformUpdated();
      setStatusMsg({ type: 'ok', text: `Updated "${p.name}".` });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update personality.' });
    }
  };

  const handleCreatePersonality = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPersName.trim() || !newPersPrompt.trim()) return;
    try {
      const res = await apiJson<{ personality: Personality }>('/api/admin/personalities', {
        method: 'POST',
        body: JSON.stringify({
          name: newPersName,
          tagline: newPersTagline || 'Custom platform persona',
          description: newPersTagline || 'Created by administrator',
          system_prompt: newPersPrompt,
        }),
      });
      setPersonalities((prev) => [...prev, res.personality]);
      setNewPersName('');
      setNewPersTagline('');
      setNewPersPrompt('');
      onPlatformUpdated();
      setStatusMsg({ type: 'ok', text: 'New personality added.' });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create personality.' });
    }
  };

  const handleUpdateTool = async (t: ToolItem, updates: { is_enabled?: boolean; description?: string; system_prompt?: string }) => {
    try {
      const res = await apiJson<{ tool: ToolItem }>(`/api/admin/tools/${t.id}`, {
        method: 'PUT',
        body: JSON.stringify(updates),
      });
      setTools((prev) => prev.map((item) => (item.id === t.id ? res.tool : item)));
      onPlatformUpdated();
      setStatusMsg({ type: 'ok', text: `Updated "${t.name}".` });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update tool.' });
    }
  };

  const handleUpdatePlan = async (plan: PricingPlan) => {
    setStatusMsg(null);
    try {
      const res = await apiJson<{ plan: PricingPlan }>(`/api/admin/plans/${plan.id}`, {
        method: 'PUT',
        body: JSON.stringify(plan),
      });
      setPlans((prev) => prev.map((p) => (p.id === plan.id ? res.plan : p)));
      setStatusMsg({ type: 'ok', text: `Saved "${plan.name}" plan configuration.` });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'Could not update plan.' });
    }
  };

  const handleClearErrors = async () => {
    await apiJson('/api/admin/errors', { method: 'DELETE' });
    loadAllAdminData();
  };

  // Protected gate view if not yet admin
  if (!isAdmin) {
    return (
      <div className="max-w-lg mx-auto my-12 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Protected Admin Console
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Authorized administrator access only.
            </p>
          </div>
        </div>

        {statusMsg && (
          <div
            className={`p-3 rounded-xl text-sm border ${
              statusMsg.type === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-200'
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        {!hasAdmin || adminPasscodeConfigured ? (
          <form onSubmit={handleClaimAdmin} className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {!hasAdmin
                ? 'No administrator account has been claimed yet. Complete this one-time setup to claim platform ownership.'
                : 'Enter the configured administrator passcode to unlock admin controls.'}
            </p>

            {adminPasscodeConfigured && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Administrator Passcode
                </label>
                <input
                  type="password"
                  required
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter ADMIN_PASSCODE"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                />
              </div>
            )}

            {!user && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Administrator Name
                  </label>
                  <input
                    type="text"
                    required
                    value={claimName}
                    onChange={(e) => setClaimName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Administrator Email
                  </label>
                  <input
                    type="email"
                    required
                    value={claimEmail}
                    onChange={(e) => setClaimEmail(e.target.value)}
                    placeholder="owner@amisai.app"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Administrator Password (min 8 chars)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={claimPassword}
                    onChange={(e) => setClaimPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors"
            >
              {user ? 'Elevate Account to Administrator' : 'Claim Administrator Access'}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              An administrator account is already configured. Sign in with your administrator credentials to access this dashboard.
            </p>
            <button
              type="button"
              onClick={onOpenSignIn}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
            >
              Open Account Sign In
            </button>
          </div>
        )}
      </div>
    );
  }

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'analytics', label: 'Analytics', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'users', label: 'Users', icon: <Users className="w-4 h-4" /> },
    { id: 'personalities', label: 'Personalities', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'tools', label: 'AI Tools', icon: <Wrench className="w-4 h-4" /> },
    { id: 'models', label: 'Models & Site', icon: <Sliders className="w-4 h-4" /> },
    { id: 'pricing', label: 'Pricing & Billing', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'errors', label: 'Error Logs', icon: <AlertTriangle className="w-4 h-4" /> },
  ];

  const maxDaily = Math.max(1, ...(overview?.dailyActivity.map((d) => d.count) || [1]));

  return (
    <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Administration Dashboard
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Manage users, AI models, personalities, tools, billing configuration, and platform health.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAllAdminData}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh Data</span>
        </button>
      </div>

      {/* Tab Bar */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setStatusMsg(null);
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              tab === t.id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {statusMsg && (
        <div
          className={`p-3.5 rounded-xl text-sm border ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-200'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Analytics Tab */}
      {tab === 'analytics' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              { label: 'Registered Users', val: overview.metrics.usersCount },
              { label: 'Active Accounts', val: overview.metrics.activeUsers },
              { label: 'Conversations', val: overview.metrics.convCount },
              { label: 'Total Messages', val: overview.metrics.msgCount },
              { label: 'Uploaded Files', val: overview.metrics.uploadCount },
            ].map((stat) => (
              <div
                key={stat.label}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
              >
                <p className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</p>
                <p className="font-display text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                  {stat.val.toLocaleString()}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Daily Message Volume */}
            <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="flex items-center gap-2 mb-4">
                <Activity className="w-4 h-4 text-blue-600" />
                <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                  Recent Daily Message Volume
                </h3>
              </div>
              {overview.dailyActivity.length === 0 ? (
                <p className="text-sm text-slate-500 py-8 text-center">No message activity recorded yet.</p>
              ) : (
                <div className="flex items-end gap-2 h-40 pt-4">
                  {overview.dailyActivity.map((d) => (
                    <div key={d.day} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                      <span className="text-[11px] font-mono tabular-nums text-slate-500">{d.count}</span>
                      <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-t-md h-24 flex items-end overflow-hidden">
                        <div
                          className="w-full bg-blue-600 rounded-t-md"
                          style={{ height: `${Math.max(8, Math.round((d.count / maxDaily) * 100))}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-mono tabular-nums text-slate-400 truncate max-w-full">
                        {d.day.slice(5)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Personality Breakdown */}
            <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white mb-4">
                AI Tool Usage Counts
              </h3>
              <div className="space-y-2.5 max-h-48 overflow-y-auto pr-1">
                {overview.topTools.map((tool) => (
                  <div key={tool.id} className="flex items-center justify-between text-xs py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                    <span className="text-slate-800 dark:text-slate-200 font-medium">{tool.name}</span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {tool.usage_count} runs
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Users Tab */}
      {tab === 'users' && (
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-2.5 text-left font-medium">User</th>
                <th className="py-2.5 text-left font-medium">Role</th>
                <th className="py-2.5 text-left font-medium">Plan</th>
                <th className="py-2.5 text-right font-medium">Today / Total</th>
                <th className="py-2.5 text-left font-medium pl-4">Status</th>
                <th className="py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No registered users found.
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 pr-4">
                      <p className="font-medium text-slate-900 dark:text-white">{u.name}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="py-3 pr-3">
                      <select
                        value={u.role}
                        disabled={u.id === user?.id}
                        onChange={(e) => handleUserPatch(u.id, { role: e.target.value })}
                        className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      >
                        <option value="user">user</option>
                        <option value="admin">admin</option>
                      </select>
                    </td>
                    <td className="py-3 pr-3">
                      <select
                        value={u.plan_id}
                        onChange={(e) => handleUserPatch(u.id, { planId: e.target.value })}
                        className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      >
                        {plans.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                      {u.daily_message_count} / {u.total_messages}
                    </td>
                    <td className="py-3 pl-4">
                      <span
                        className={`text-xs font-medium ${
                          u.status === 'active'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {u.status}
                      </span>
                    </td>
                    <td className="py-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleUserPatch(u.id, { resetDailyUsage: true })}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        Reset Quota
                      </button>
                      {u.id !== user?.id && (
                        <button
                          type="button"
                          onClick={() =>
                            handleUserPatch(u.id, { status: u.status === 'active' ? 'suspended' : 'active' })
                          }
                          className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          {u.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Personalities Tab */}
      {tab === 'personalities' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreatePersonality}
            className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3"
          >
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <Plus className="w-4 h-4" />
              <span>Add Platform Personality</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={newPersName}
                onChange={(e) => setNewPersName(e.target.value)}
                placeholder="Personality Name (e.g., Mentor AI)"
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
              <input
                type="text"
                value={newPersTagline}
                onChange={(e) => setNewPersTagline(e.target.value)}
                placeholder="Short tagline"
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
            </div>
            <textarea
              rows={2}
              required
              value={newPersPrompt}
              onChange={(e) => setNewPersPrompt(e.target.value)}
              placeholder="System prompt defining how this personality behaves..."
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
            >
              Add Personality
            </button>
          </form>

          <div className="space-y-3">
            {personalities.map((p) => (
              <div
                key={p.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3"
              >
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h4 className="font-semibold text-sm text-slate-900 dark:text-white">{p.name}</h4>
                    <p className="text-xs text-slate-500">{p.tagline}</p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(p.is_enabled)}
                      onChange={(e) => handleUpdatePersonality(p, { is_enabled: e.target.checked })}
                      className="w-4 h-4 accent-blue-600"
                    />
                    <span>Enabled</span>
                  </label>
                </div>
                <textarea
                  rows={2}
                  defaultValue={p.system_prompt}
                  onBlur={(e) => {
                    if (e.target.value !== p.system_prompt) {
                      handleUpdatePersonality(p, { system_prompt: e.target.value });
                    }
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* AI Tools Tab */}
      {tab === 'tools' && (
        <div className="space-y-3">
          {tools.map((t) => (
            <div
              key={t.id}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h4 className="font-semibold text-sm text-slate-900 dark:text-white">
                    {t.name}{' '}
                    <span className="text-xs font-normal text-slate-500">· {t.category}</span>
                  </h4>
                  <p className="text-xs text-slate-500">{t.description}</p>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {t.usage_count} runs
                  </span>
                  <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(t.is_enabled)}
                      onChange={(e) => handleUpdateTool(t, { is_enabled: e.target.checked })}
                      className="w-4 h-4 accent-blue-600"
                    />
                    <span>Enabled</span>
                  </label>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Models & Site Config Tab */}
      {tab === 'models' && (
        <form
          onSubmit={handleSaveConfig}
          className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5"
        >
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center gap-2.5">
              <Settings className="w-4 h-4 text-blue-600" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Gemini Server API Connection
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Configured via server environment Secrets (GEMINI_API_KEY).
                </p>
              </div>
            </div>
            <span
              className={`text-xs font-semibold ${
                aiConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {aiConfigured ? 'Connected' : 'API Key Missing'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Active Gemini Model
              </label>
              <select
                value={config.default_model || 'gemini-4-hydrogen'}
                onChange={(e) => setConfig({ ...config, default_model: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              >
                <option value="gemini-4-hydrogen">gemini-4-hydrogen (Balanced Intelligence & Speed)</option>
                <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite (Ultra-Low Latency)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Reasoning Depth (Thinking Level)
              </label>
              <select
                value={config.thinking_level || 'MEDIUM'}
                onChange={(e) => setConfig({ ...config, thinking_level: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              >
                <option value="LOW">LOW (Fastest)</option>
                <option value="MEDIUM">MEDIUM (Recommended)</option>
                <option value="HIGH">HIGH (Deep Reasoning)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Guest Daily Message Limit
              </label>
              <input
                type="number"
                min={5}
                max={1000}
                value={config.guest_daily_limit || '50'}
                onChange={(e) => setConfig({ ...config, guest_daily_limit: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Max Upload File Size (MB)
              </label>
              <input
                type="number"
                min={1}
                max={25}
                value={config.max_upload_mb || '10'}
                onChange={(e) => setConfig({ ...config, max_upload_mb: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Homepage Welcome Message
            </label>
            <input
              type="text"
              value={config.welcome_message || ''}
              onChange={(e) => setConfig({ ...config, welcome_message: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
          </div>

          <div className="flex flex-wrap gap-6">
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={config.allow_registration !== 'false'}
                onChange={(e) =>
                  setConfig({ ...config, allow_registration: e.target.checked ? 'true' : 'false' })
                }
                className="w-4 h-4 accent-blue-600"
              />
              <span>Allow New User Registration</span>
            </label>
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={config.maintenance_mode === 'true'}
                onChange={(e) =>
                  setConfig({ ...config, maintenance_mode: e.target.checked ? 'true' : 'false' })
                }
                className="w-4 h-4 accent-rose-600"
              />
              <span>Enable Maintenance Mode</span>
            </label>
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
          >
            <Check className="w-4 h-4" />
            <span>Save Platform Settings</span>
          </button>
        </form>
      )}

      {/* Pricing & Payment Configuration Tab */}
      {tab === 'pricing' && (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveConfig}
            className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4"
          >
            <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Owner Payment Configuration
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Paid subscriptions remain disabled until currency, payment purpose, and billing activation are explicitly set here.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Default Billing Currency (e.g. USD, NGN, EUR, GBP)
                </label>
                <input
                  type="text"
                  value={config.payment_currency || ''}
                  onChange={(e) => setConfig({ ...config, payment_currency: e.target.value.toUpperCase() })}
                  placeholder="Leave blank until established"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Payment Purpose
                </label>
                <input
                  type="text"
                  value={config.payment_purpose || ''}
                  onChange={(e) => setConfig({ ...config, payment_purpose: e.target.value })}
                  placeholder="e.g., Monthly Pro Studio AI access"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                />
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={config.payment_gateway_configured === 'true'}
                onChange={(e) =>
                  setConfig({ ...config, payment_gateway_configured: e.target.checked ? 'true' : 'false' })
                }
                className="w-4 h-4 accent-blue-600"
              />
              <span>Mark Owner Payment Configuration as Active</span>
            </label>
            <div>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
              >
                Save Payment Settings
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {plans.map((plan) => (
              <div
                key={plan.id}
                className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3"
              >
                <h4 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                  {plan.name}
                </h4>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-slate-500 mb-1">Price Amount</label>
                    <input
                      type="number"
                      min={0}
                      value={plan.price_amount}
                      onChange={(e) =>
                        setPlans((prev) =>
                          prev.map((p) => (p.id === plan.id ? { ...p, price_amount: Number(e.target.value) } : p))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Currency</label>
                    <input
                      type="text"
                      value={plan.currency}
                      onChange={(e) =>
                        setPlans((prev) =>
                          prev.map((p) => (p.id === plan.id ? { ...p, currency: e.target.value } : p))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Daily Message Limit</label>
                    <input
                      type="number"
                      min={1}
                      value={plan.daily_message_limit}
                      onChange={(e) =>
                        setPlans((prev) =>
                          prev.map((p) =>
                            p.id === plan.id ? { ...p, daily_message_limit: Number(e.target.value) } : p
                          )
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Max Upload (MB)</label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={plan.max_file_size_mb}
                      onChange={(e) =>
                        setPlans((prev) =>
                          prev.map((p) =>
                            p.id === plan.id ? { ...p, max_file_size_mb: Number(e.target.value) } : p
                          )
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums"
                    />
                  </div>
                </div>
                <div className="text-xs">
                  <label className="block text-slate-500 mb-1">Explicit Purpose</label>
                  <input
                    type="text"
                    value={plan.purpose}
                    onChange={(e) =>
                      setPlans((prev) =>
                        prev.map((p) => (p.id === plan.id ? { ...p, purpose: e.target.value } : p))
                      )
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div className="flex items-center justify-between pt-2">
                  <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={plan.is_purchasable}
                      onChange={(e) =>
                        setPlans((prev) =>
                          prev.map((p) => (p.id === plan.id ? { ...p, is_purchasable: e.target.checked } : p))
                        )
                      }
                      className="w-4 h-4 accent-blue-600"
                    />
                    <span>Activate Plan Purchases</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => handleUpdatePlan(plan)}
                    className="px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium"
                  >
                    Save Plan
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Error Logs Tab */}
      {tab === 'errors' && overview && (
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Platform Error Monitor
            </h3>
            {overview.recentErrors.length > 0 && (
              <button
                type="button"
                onClick={handleClearErrors}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Logs</span>
              </button>
            )}
          </div>
          {overview.recentErrors.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">No errors logged. Everything is running smoothly.</p>
          ) : (
            <div className="space-y-2">
              {overview.recentErrors.map((err) => (
                <div
                  key={err.id}
                  className="p-3 rounded-xl border border-rose-200/70 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/20 text-xs"
                >
                  <div className="flex items-center justify-between text-rose-700 dark:text-rose-300 font-semibold">
                    <span>{err.source}</span>
                    <span className="font-mono tabular-nums">{err.created_at.replace('T', ' ').slice(0, 19)}</span>
                  </div>
                  <p className="text-slate-800 dark:text-slate-200 mt-1">{err.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
