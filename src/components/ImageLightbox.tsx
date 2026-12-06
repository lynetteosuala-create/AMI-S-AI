import { Download, Layers, Pencil, RefreshCw, X } from 'lucide-react';
import React, { useEffect } from 'react';
import type { UploadedAttachment } from '../types.ts';

interface ImageLightboxProps {
  image: UploadedAttachment | null;
  onClose: () => void;
  onSave: (att: UploadedAttachment) => void;
  onRegenerate?: (att: UploadedAttachment) => void;
  onVariation?: (att: UploadedAttachment) => void;
  onStartEdit?: (att: UploadedAttachment) => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  image,
  onClose,
  onSave,
  onRegenerate,
  onVariation,
  onStartEdit,
}) => {
  useEffect(() => {
    if (!image) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [image, onClose]);

  if (!image) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[92vh] rounded-3xl overflow-hidden border border-sky-200/80 dark:border-slate-700 bg-gradient-to-br from-white via-[#F5F9FF] to-[#FFF4FA] dark:from-slate-900 dark:via-slate-900 dark:to-slate-950 shadow-2xl flex flex-col"
      >
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-sky-100 dark:border-slate-800">
          <div className="min-w-0">
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white truncate">
              {image.generated ? "AMI'S AI Generated Image" : image.originalName}
            </h3>
            {image.imagePrompt && (
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {image.imagePrompt}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close image viewer"
            className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-sky-50 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-4 sm:p-6 flex items-center justify-center bg-gradient-to-br from-sky-50/70 via-violet-50/50 to-pink-50/70 dark:from-slate-950 dark:to-slate-900">
          <img
            src={image.url}
            alt={image.imagePrompt || image.originalName}
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[64vh] rounded-2xl object-contain shadow-lg border border-white/80 dark:border-slate-800"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-sky-100 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSave(image)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-teal-500 hover:from-sky-600 hover:to-teal-600 text-white text-xs font-semibold shadow-xs transition-all whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Save Image</span>
            </button>
            {image.generated && onRegenerate && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRegenerate(image);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-200 hover:bg-violet-100 dark:hover:bg-violet-900/50 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Regenerate</span>
              </button>
            )}
            {image.generated && onVariation && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onVariation(image);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-pink-200 dark:border-pink-800 bg-pink-50 dark:bg-pink-950/40 text-pink-700 dark:text-pink-200 hover:bg-pink-100 dark:hover:bg-pink-900/50 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Variations</span>
              </button>
            )}
            {onStartEdit && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onStartEdit(image);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit Image</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
