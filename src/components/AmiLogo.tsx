import React from 'react';

interface AmiLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
}

export const AmiLogo: React.FC<AmiLogoProps> = ({
  size = 'md',
  showWordmark = true,
  className = '',
}) => {
  const dim = size === 'sm' ? 28 : size === 'lg' ? 44 : 34;

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={dim}
        height={dim}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="amiGradPrimary" x1="2" y1="2" x2="38" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0EA5E9" />
            <stop offset="38%" stopColor="#14B8A6" />
            <stop offset="72%" stopColor="#8B5CF6" />
            <stop offset="100%" stopColor="#EC4899" />
          </linearGradient>
          <linearGradient id="amiGradInner" x1="12" y1="10" x2="28" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#E0F2FE" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="36" height="36" rx="11" fill="url(#amiGradPrimary)" />
        <path
          d="M20 9.5L29.5 29H25.2L23.2 24.4H16.8L14.8 29H10.5L20 9.5ZM20 15.1L18.1 21H21.9L20 15.1Z"
          fill="url(#amiGradInner)"
        />
        <circle cx="30" cy="11" r="2.3" fill="#FDE7F3" />
      </svg>
      {showWordmark && (
        <span
          className={`font-display font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 ${
            size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg'
          }`}
        >
          AMI&apos;S AI
        </span>
      )}
    </div>
  );
};
