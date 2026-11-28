import { Check, Copy, ExternalLink, Globe, X } from 'lucide-react';
import React, { useState } from 'react';
import type { LinkPreviewData } from '../types.ts';

interface LinkPreviewCardProps {
  preview: LinkPreviewData;
  onRemove?: () => void;
  compact?: boolean;
}

type ShareFormat = 'standard' | 'whatsapp' | 'telegram' | 'facebook';

export const LinkPreviewCard: React.FC<LinkPreviewCardProps> = ({ preview, onRemove, compact = false }) => {
  const [format, setFormat] = useState<ShareFormat>('standard');
  const [imgFailed, setImgFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  const safeHref =
    preview.finalUrl.startsWith('http://') || preview.finalUrl.startsWith('https://')
      ? preview.finalUrl
      : preview.url.startsWith('http://') || preview.url.startsWith('https://')
        ? preview.url
        : '#';

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(safeHref);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 overflow-hidden transition-colors">
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80">
        <div className="flex items-center gap-1 min-w-0">
          {(['standard', 'whatsapp', 'telegram', 'facebook'] as ShareFormat[]).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFormat(tab)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md capitalize transition-colors whitespace-nowrap shrink-0 ${
                format === tab
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs border border-slate-200 dark:border-slate-700'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleCopyLink}
            title="Copy URL"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              title="Remove link preview"
              className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <a
        href={safeHref}
        target="_blank"
        rel="noopener noreferrer"
        className="block group hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
      >
        {format === 'standard' && (
          <div className={`flex ${compact ? 'flex-row items-center' : 'flex-col sm:flex-row'} gap-3 p-3`}>
            {preview.image && !imgFailed ? (
              <img
                src={preview.image}
                alt={preview.title}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className={`${
                  compact ? 'w-20 h-16' : 'w-full sm:w-36 h-32 sm:h-24'
                } object-cover rounded-lg border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-800`}
              />
            ) : (
              <div
                className={`${
                  compact ? 'w-16 h-14' : 'w-full sm:w-32 h-24'
                } rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 text-slate-400`}
              >
                <Globe className="w-6 h-6" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mb-1">
                {preview.favicon && (
                  <img
                    src={preview.favicon}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                    className="w-3.5 h-3.5 rounded-xs shrink-0"
                  />
                )}
                <span className="truncate">{preview.siteName || preview.domain}</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{preview.domain}</span>
              </div>
              <h4 className="font-semibold text-sm text-slate-900 dark:text-white line-clamp-1 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                {preview.title}
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-1 leading-relaxed">
                {preview.description}
              </p>
              <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400">
                <span className="truncate max-w-[260px]">{preview.finalUrl}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </div>
            </div>
          </div>
        )}

        {format === 'whatsapp' && (
          <div className="p-3 bg-emerald-50/40 dark:bg-emerald-950/20">
            <div className="rounded-lg bg-white dark:bg-slate-800 border border-emerald-200/80 dark:border-emerald-900/60 overflow-hidden flex items-stretch">
              {preview.platforms.whatsapp.image && !imgFailed && (
                <img
                  src={preview.platforms.whatsapp.image}
                  alt={preview.platforms.whatsapp.title}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-24 object-cover shrink-0 bg-slate-100 dark:bg-slate-700"
                />
              )}
              <div className="p-2.5 min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-900 dark:text-white line-clamp-2">
                  {preview.platforms.whatsapp.title}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                  {preview.platforms.whatsapp.subtitle}
                </p>
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1 truncate">
                  {preview.platforms.whatsapp.domain}
                </p>
              </div>
            </div>
          </div>
        )}

        {format === 'telegram' && (
          <div className="p-3 bg-sky-50/40 dark:bg-sky-950/20">
            <div className="rounded-lg bg-white dark:bg-slate-800 border border-sky-200/80 dark:border-sky-900/60 p-3">
              <p className="text-xs font-semibold text-sky-600 dark:text-sky-400">
                {preview.platforms.telegram.siteName}
              </p>
              <p className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5 line-clamp-1">
                {preview.platforms.telegram.title}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">
                {preview.platforms.telegram.description}
              </p>
              {preview.platforms.telegram.image && !imgFailed && (
                <img
                  src={preview.platforms.telegram.image}
                  alt={preview.platforms.telegram.title}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="mt-2.5 w-full h-36 object-cover rounded-md border border-slate-200 dark:border-slate-700"
                />
              )}
            </div>
          </div>
        )}

        {format === 'facebook' && (
          <div className="bg-slate-100/70 dark:bg-slate-800/70">
            {preview.platforms.facebook.image && !imgFailed && (
              <img
                src={preview.platforms.facebook.image}
                alt={preview.platforms.facebook.title}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-40 object-cover border-b border-slate-200 dark:border-slate-700"
              />
            )}
            <div className="p-3">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tracking-wide">
                {preview.platforms.facebook.domain}
              </p>
              <p className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5 line-clamp-1">
                {preview.platforms.facebook.title}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2">
                {preview.platforms.facebook.description}
              </p>
            </div>
          </div>
        )}
      </a>
    </div>
  );
};
