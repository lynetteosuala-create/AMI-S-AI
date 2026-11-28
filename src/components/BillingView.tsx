import { AlertCircle, Check, CreditCard, ShieldCheck } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiJson } from '../lib/api.ts';
import type { PricingPlan, UsageInfo, User } from '../types.ts';

interface BillingViewProps {
  user: User | null;
  onOpenAccountSettings: () => void;
}

interface PaymentRecord {
  id: string;
  plan_id: string;
  amount: number;
  currency: string;
  purpose: string;
  status: string;
  reference: string;
  created_at: string;
}

export const BillingView: React.FC<BillingViewProps> = ({ user, onOpenAccountSettings }) => {
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const [plans, setPlans] = useState<PricingPlan[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [paymentConfig, setPaymentConfig] = useState<{
    gatewayConfigured: boolean;
    currency: string;
    purpose: string;
    notice: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(true);

  const loadBilling = async () => {
    setLoading(true);
    try {
      const data = await apiJson<{
        usage: UsageInfo;
        plans: PricingPlan[];
        payments: PaymentRecord[];
        paymentConfig: { gatewayConfigured: boolean; currency: string; purpose: string; notice: string };
      }>('/api/billing/overview');
      setUsage(data.usage);
      setPlans(data.plans);
      setPayments(data.payments);
      setPaymentConfig(data.paymentConfig);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load billing.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBilling();
  }, [user]);

  const handleSelectPlan = async (plan: PricingPlan) => {
    setFeedback(null);
    if (!user) {
      onOpenAccountSettings();
      return;
    }
    try {
      const res = await apiJson<{ message: string }>('/api/billing/request-plan', {
        method: 'POST',
        body: JSON.stringify({ planId: plan.id }),
      });
      setFeedback({ type: 'ok', text: res.message });
      loadBilling();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not switch plan.' });
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto p-6 space-y-4">
        <div className="h-28 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="h-60 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
          <div className="h-60 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
        </div>
      </div>
    );
  }

  const pct = usage ? Math.min(100, Math.round((usage.usedToday / Math.max(1, usage.dailyLimit)) * 100)) : 0;

  return (
    <div className="max-w-5xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Usage &amp; Subscription Management
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Track your daily message quota, file allowance, and owner-configured plans.
        </p>
      </div>

      {/* Usage Summary */}
      {usage && (
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Plan</p>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                {usage.planName}
              </h2>
            </div>
            <div className="grid grid-cols-3 gap-6 text-right">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Today</p>
                <p className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                  {usage.usedToday} / {usage.dailyLimit}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Max Upload</p>
                <p className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                  {usage.maxFileSizeMb} MB
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Lifetime</p>
                <p className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                  {usage.totalMessages}
                </p>
              </div>
            </div>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-blue-600 transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      )}

      {paymentConfig && !paymentConfig.gatewayConfigured && (
        <div className="flex items-start gap-3 p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-sm text-amber-900 dark:text-amber-200">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Owner Payment Configuration Pending</p>
            <p className="text-xs mt-1 leading-relaxed">
              {paymentConfig.notice ||
                'Paid subscriptions remain paused until the platform owner explicitly establishes the billing currency, payment purpose, and gateway configuration in the Admin Dashboard.'}
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-sm ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Plans Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {plans.map((plan) => {
          const isCurrent = usage?.planId === plan.id;
          const isPaidUnconfigured =
            plan.id !== 'free' &&
            (!plan.is_purchasable || plan.currency === 'UNCONFIGURED' || !paymentConfig?.gatewayConfigured);

          return (
            <div
              key={plan.id}
              className={`p-5 rounded-2xl border flex flex-col justify-between ${
                isCurrent
                  ? 'border-blue-600 bg-white dark:bg-slate-900'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {plan.target_audience}
                  </span>
                  {isCurrent && (
                    <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                      Current Plan
                    </span>
                  )}
                </div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white mt-1">
                  {plan.name}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  {plan.description}
                </p>

                <div className="mt-4 pb-4 border-b border-slate-100 dark:border-slate-800">
                  {plan.price_amount === 0 && plan.currency === 'FREE' ? (
                    <p className="font-display text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                      Free
                    </p>
                  ) : isPaidUnconfigured ? (
                    <div>
                      <p className="font-display text-lg font-semibold text-slate-700 dark:text-slate-200">
                        Not Yet Activated
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {plan.purpose}
                      </p>
                    </div>
                  ) : (
                    <div>
                      <p className="font-display text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                        {plan.currency} {plan.price_amount.toLocaleString()}{' '}
                        <span className="text-xs font-normal text-slate-500">/ {plan.billing_cycle}</span>
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Purpose: {plan.purpose}
                      </p>
                    </div>
                  )}
                </div>

                <ul className="mt-4 space-y-2">
                  {plan.features.map((feat, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300">
                      <Check className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() => handleSelectPlan(plan)}
                disabled={isCurrent}
                className={`mt-6 w-full py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  isCurrent
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-default'
                    : isPaidUnconfigured
                      ? 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      : 'bg-blue-600 hover:bg-blue-700 text-white'
                }`}
              >
                {isCurrent
                  ? 'Active'
                  : !user
                    ? 'Sign In to Manage Plan'
                    : isPaidUnconfigured
                      ? 'Awaiting Owner Configuration'
                      : `Select ${plan.name}`}
              </button>
            </div>
          );
        })}
      </div>

      {/* Payment History */}
      <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex items-center gap-2 mb-4">
          <CreditCard className="w-4 h-4 text-slate-500" />
          <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
            Payment History
          </h3>
        </div>
        {!user ? (
          <div className="text-sm text-slate-500 dark:text-slate-400 py-4 flex items-center justify-between gap-4">
            <span>Sign in to view your subscription records and payment history.</span>
            <button
              type="button"
              onClick={onOpenAccountSettings}
              className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium shrink-0"
            >
              Sign In
            </button>
          </div>
        ) : payments.length === 0 ? (
          <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400 py-4">
            <ShieldCheck className="w-4 h-4 text-slate-400" />
            <span>No payment transactions recorded yet.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-2 text-left font-medium">Reference</th>
                  <th className="py-2 text-left font-medium">Purpose</th>
                  <th className="py-2 text-right font-medium">Amount</th>
                  <th className="py-2 text-left font-medium pl-4">Status</th>
                  <th className="py-2 text-right font-medium">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 font-mono text-xs text-slate-800 dark:text-slate-200">
                      {p.reference}
                    </td>
                    <td className="py-2.5 text-xs text-slate-600 dark:text-slate-300">{p.purpose}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-xs font-medium text-slate-900 dark:text-white">
                      {p.currency} {p.amount.toLocaleString()}
                    </td>
                    <td className="py-2.5 pl-4 text-xs capitalize text-slate-600 dark:text-slate-300">
                      {p.status}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-xs text-slate-500">
                      {p.created_at.slice(0, 10)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
