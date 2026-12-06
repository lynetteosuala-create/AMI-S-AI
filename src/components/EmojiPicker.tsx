import { Search, Smile, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';

interface EmojiPickerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (emoji: string) => void;
}

interface EmojiEntry {
  char: string;
  keywords: string;
}

interface EmojiCategory {
  id: string;
  label: string;
  items: EmojiEntry[];
}

const RECENT_EMOJIS_KEY = 'amis_ai_recent_emojis';

const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'smileys',
    label: 'Smileys',
    items: [
      { char: '😊', keywords: 'smile happy warm' },
      { char: '😄', keywords: 'grin happy joy' },
      { char: '😂', keywords: 'laugh funny lol tears' },
      { char: '🤣', keywords: 'rofl laugh funny' },
      { char: '🥹', keywords: 'touched happy cute' },
      { char: '😍', keywords: 'love heart eyes' },
      { char: '🥰', keywords: 'love adore warm' },
      { char: '😎', keywords: 'cool sunglasses vibe' },
      { char: '🤩', keywords: 'star excited wow' },
      { char: '🥳', keywords: 'party celebrate birthday' },
      { char: '😏', keywords: 'smirk savage cheeky' },
      { char: '😜', keywords: 'wink playful funny' },
      { char: '🤔', keywords: 'think hmm question' },
      { char: '🤭', keywords: 'giggle oops cute' },
      { char: '😌', keywords: 'calm relaxed peace' },
      { char: '😴', keywords: 'sleep tired rest' },
      { char: '🤯', keywords: 'mind blown shocked' },
      { char: '😇', keywords: 'angel sweet innocent' },
      { char: '🤗', keywords: 'hug friendly warm' },
      { char: '🙌', keywords: 'yay celebrate praise' },
    ],
  },
  {
    id: 'hearts',
    label: 'Hearts & Vibes',
    items: [
      { char: '💜', keywords: 'purple heart love' },
      { char: '🩵', keywords: 'light blue heart sky' },
      { char: '🩷', keywords: 'pink heart cute' },
      { char: '❤️', keywords: 'red heart love' },
      { char: '💖', keywords: 'sparkling heart pink' },
      { char: '✨', keywords: 'sparkle magic shine' },
      { char: '🌸', keywords: 'flower blossom pink' },
      { char: '🌹', keywords: 'rose flower pink' },
      { char: '🦋', keywords: 'butterfly aesthetic blue' },
      { char: '🌈', keywords: 'rainbow colorful' },
      { char: '🔥', keywords: 'fire savage hot lit' },
      { char: '💅', keywords: 'nails slay sassy' },
      { char: '💀', keywords: 'skull laugh dead savage' },
      { char: '👑', keywords: 'crown queen king' },
      { char: '💎', keywords: 'diamond gem luxury' },
      { char: '💫', keywords: 'star dizzy magic' },
    ],
  },
  {
    id: 'gestures',
    label: 'Reactions',
    items: [
      { char: '👍', keywords: 'thumbs up yes good' },
      { char: '👏', keywords: 'clap applause' },
      { char: '🫶', keywords: 'heart hands love' },
      { char: '🙏', keywords: 'please thanks pray' },
      { char: '👋', keywords: 'wave hello hi bye' },
      { char: '✌️', keywords: 'peace victory' },
      { char: '🤞', keywords: 'fingers crossed luck' },
      { char: '💪', keywords: 'strong muscle power' },
      { char: '👀', keywords: 'eyes look watching' },
      { char: '💯', keywords: '100 perfect' },
      { char: '✅', keywords: 'check done yes' },
      { char: '⚡', keywords: 'lightning fast energy' },
      { char: '🚀', keywords: 'rocket launch space' },
      { char: '🎯', keywords: 'target goal focus' },
      { char: '💡', keywords: 'idea light bulb' },
      { char: '🧠', keywords: 'brain smart think' },
    ],
  },
  {
    id: 'creative',
    label: 'Study & Art',
    items: [
      { char: '🎨', keywords: 'art paint palette design' },
      { char: '📸', keywords: 'camera photo picture' },
      { char: '🖼️', keywords: 'frame picture image art' },
      { char: '📚', keywords: 'books study homework' },
      { char: '✏️', keywords: 'pencil write school' },
      { char: '🎓', keywords: 'graduation study school' },
      { char: '💻', keywords: 'laptop code computer' },
      { char: '🎵', keywords: 'music note song' },
      { char: '🎧', keywords: 'headphones audio listen' },
      { char: '🎤', keywords: 'mic voice sing' },
      { char: '🌟', keywords: 'star bright glow' },
      { char: '☀️', keywords: 'sun bright morning' },
      { char: '🌙', keywords: 'moon night sleep' },
      { char: '🌊', keywords: 'ocean wave water blue' },
      { char: '☕', keywords: 'coffee tea morning' },
      { char: '🎂', keywords: 'cake birthday party' },
    ],
  },
];

export const EmojiPicker: React.FC<EmojiPickerProps> = ({ isOpen, onClose, onSelect }) => {
  const [activeCategory, setActiveCategory] = useState('smileys');
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(RECENT_EMOJIS_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 12) : [];
    } catch {
      return [];
    }
  });
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-emoji-toggle="true"]')) return;
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, [isOpen, onClose]);

  const displayedItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      return EMOJI_CATEGORIES.flatMap((c) => c.items).filter(
        (item) => item.keywords.includes(q) || item.char.includes(q)
      );
    }
    return EMOJI_CATEGORIES.find((c) => c.id === activeCategory)?.items || EMOJI_CATEGORIES[0].items;
  }, [activeCategory, query]);

  if (!isOpen) return null;

  const handlePick = (char: string) => {
    onSelect(char);
    setRecent((prev) => {
      const next = [char, ...prev.filter((e) => e !== char)].slice(0, 12);
      try {
        window.localStorage.setItem(RECENT_EMOJIS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  return (
    <div
      ref={containerRef}
      className="w-72 sm:w-80 rounded-2xl border border-sky-200/90 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-[0_18px_45px_rgba(99,102,241,0.18)] p-3 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
          <Smile className="w-3.5 h-3.5 text-pink-500" />
          <span>Emojis</span>
        </div>
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search emoji..."
            className="w-full pl-7 pr-2.5 py-1 rounded-lg border border-sky-100 dark:border-slate-700 bg-sky-50/50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-sky-400"
          />
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close emoji picker"
          className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {!query.trim() && recent.length > 0 && (
        <div className="space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Recently used</p>
          <div className="flex flex-wrap gap-1">
            {recent.map((char) => (
              <button
                key={`recent-${char}`}
                type="button"
                data-sound="emoji"
                onClick={() => handlePick(char)}
                className="w-8 h-8 rounded-lg hover:bg-sky-50 dark:hover:bg-slate-800 flex items-center justify-center text-lg transition-transform active:scale-90"
              >
                {char}
              </button>
            ))}
          </div>
        </div>
      )}

      {!query.trim() && (
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {EMOJI_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                activeCategory === cat.id
                  ? 'bg-gradient-to-r from-sky-500 to-violet-500 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-sky-50 dark:hover:bg-slate-800'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-8 gap-1 max-h-44 overflow-y-auto pr-0.5">
        {displayedItems.map((item) => (
          <button
            key={`${item.char}-${item.keywords}`}
            type="button"
            data-sound="emoji"
            onClick={() => handlePick(item.char)}
            className="w-8 h-8 rounded-lg hover:bg-gradient-to-br hover:from-sky-50 hover:to-pink-50 dark:hover:bg-slate-800 flex items-center justify-center text-lg transition-transform hover:scale-110 active:scale-90"
          >
            {item.char}
          </button>
        ))}
        {displayedItems.length === 0 && (
          <div className="col-span-8 py-6 text-center text-xs text-slate-400">No matching emojis</div>
        )}
      </div>
    </div>
  );
};
