import {
  ArrowRight,
  BookOpen,
  Check,
  Code2,
  Copy,
  FileText,
  Languages,
  Lightbulb,
  MessageSquare,
  PenTool,
  Sparkles,
  Square,
  Wand2,
} from 'lucide-react';
import React, { useRef, useState } from 'react';
import { streamSse } from '../lib/api.ts';
import type { ToolItem } from '../types.ts';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';

interface ToolsStudioProps {
  tools: ToolItem[];
  onContinueInChat: (prompt: string, result: string, toolName: string) => void;
}

const TOOL_ICONS: Record<string, React.ReactNode> = {
  'writing-assistant': <PenTool className="w-5 h-5" />,
  'study-assistant': <BookOpen className="w-5 h-5" />,
  'brainstorming-assistant': <Lightbulb className="w-5 h-5" />,
  'coding-assistant': <Code2 className="w-5 h-5" />,
  'explanation-tool': <Sparkles className="w-5 h-5" />,
  summarizer: <FileText className="w-5 h-5" />,
  translator: <Languages className="w-5 h-5" />,
  'creative-writing': <Wand2 className="w-5 h-5" />,
  'conversation-assistant': <MessageSquare className="w-5 h-5" />,
};

export const ToolsStudio: React.FC<ToolsStudioProps> = ({ tools, onContinueInChat }) => {
  const [selectedToolId, setSelectedToolId] = useState<string>(tools[0]?.id || 'writing-assistant');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [inputText, setInputText] = useState('');
  const [optionA, setOptionA] = useState('');
  const [optionB, setOptionB] = useState('');
  const [output, setOutput] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const categories = ['All', ...Array.from(new Set(tools.map((t) => t.category)))];
  const filteredTools = categoryFilter === 'All' ? tools : tools.filter((t) => t.category === categoryFilter);
  const activeTool = tools.find((t) => t.id === selectedToolId) || tools[0];

  const handleSelectTool = (id: string) => {
    setSelectedToolId(id);
    setOutput('');
    setError(null);
    setOptionA('');
    setOptionB('');
  };

  const getToolConfigSummary = () => {
    if (!activeTool) return '';
    switch (activeTool.id) {
      case 'writing-assistant':
        return `Tone: ${optionA || 'Polished & Clear'}, Format: ${optionB || 'Article / Essay'}`;
      case 'study-assistant':
        return `Study Format: ${optionA || 'Structured Guide + Practice Quiz'}, Level: ${optionB || 'Intermediate'}`;
      case 'brainstorming-assistant':
        return `Angle: ${optionA || '10 Diverse Ideas with Feasibility'}`;
      case 'coding-assistant':
        return `Language/Stack: ${optionA || 'Auto-detect'}, Task: ${optionB || 'Implement & Explain'}`;
      case 'explanation-tool':
        return `Depth: ${optionA || 'Clear Intermediate with Analogies'}`;
      case 'summarizer':
        return `Format: ${optionA || 'Executive Summary + Bullet Takeaways'}`;
      case 'translator':
        return `Target Language: ${optionA || 'Spanish'}, Register: ${optionB || 'Natural / Conversational'}`;
      case 'creative-writing':
        return `Genre: ${optionA || 'Contemporary Fiction'}, Mood: ${optionB || 'Vivid & Engaging'}`;
      case 'conversation-assistant':
        return `Mode: ${optionA || 'Interactive Roleplay & Feedback'}`;
      default:
        return optionA;
    }
  };

  const handleRunTool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTool || !inputText.trim() || isRunning) return;

    setIsRunning(true);
    setOutput('');
    setError(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamSse(
        `/api/tools/${activeTool.id}/run`,
        {
          prompt: inputText,
          optionsText: getToolConfigSummary(),
        },
        {
          signal: controller.signal,
          onEvent: (ev) => {
            if (ev.type === 'chunk' && typeof ev.text === 'string') {
              setOutput((prev) => prev + ev.text);
            } else if (ev.type === 'error') {
              setError(String(ev.error || 'Tool generation failed.'));
            }
          },
        }
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Failed to run tool.');
      }
    } finally {
      setIsRunning(false);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    setIsRunning(false);
  };

  const handleCopy = async () => {
    if (!output) return;
    await navigator.clipboard.writeText(output);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  if (!activeTool) {
    return (
      <div className="p-8 text-center text-slate-500 dark:text-slate-400">
        No AI tools are currently enabled.
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            AI Tools Studio
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Purpose-built workflows connected directly to the AMI&apos;S AI engine.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-x-auto">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                categoryFilter === cat
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Tool Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {filteredTools.map((tool) => {
          const selected = tool.id === activeTool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => handleSelectTool(tool.id)}
              className={`text-left p-4 rounded-xl border transition-colors ${
                selected
                  ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30 dark:border-blue-500'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <div
                  className={`p-2 rounded-lg ${
                    selected
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {TOOL_ICONS[tool.id] || <Sparkles className="w-5 h-5" />}
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                  {tool.category}
                </span>
              </div>
              <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                {tool.name}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                {tool.description}
              </p>
            </button>
          );
        })}
      </div>

      {/* Active Tool Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <form
          onSubmit={handleRunTool}
          className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4"
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-blue-600 text-white">
              {TOOL_ICONS[activeTool.id] || <Sparkles className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                {activeTool.name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{activeTool.description}</p>
            </div>
          </div>

          {/* Contextual Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {activeTool.id === 'translator' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Target Language
                  </label>
                  <input
                    type="text"
                    value={optionA}
                    onChange={(e) => setOptionA(e.target.value)}
                    placeholder="e.g., French, Spanish, Japanese, Yoruba"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Register / Style
                  </label>
                  <select
                    value={optionB}
                    onChange={(e) => setOptionB(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="">Natural & Idiomatic</option>
                    <option value="Formal Business">Formal Business</option>
                    <option value="Casual Conversational">Casual Conversational</option>
                    <option value="Literal with Notes">Literal with Notes</option>
                  </select>
                </div>
              </>
            )}

            {activeTool.id === 'coding-assistant' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Language / Stack
                  </label>
                  <input
                    type="text"
                    value={optionA}
                    onChange={(e) => setOptionA(e.target.value)}
                    placeholder="TypeScript, Python, SQL, Go..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Task Type
                  </label>
                  <select
                    value={optionB}
                    onChange={(e) => setOptionB(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="">Write / Implement</option>
                    <option value="Debug & Fix">Debug & Fix</option>
                    <option value="Refactor & Optimize">Refactor & Optimize</option>
                    <option value="Explain Line by Line">Explain Line by Line</option>
                  </select>
                </div>
              </>
            )}

            {activeTool.id !== 'translator' && activeTool.id !== 'coding-assistant' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Style / Depth
                  </label>
                  <input
                    type="text"
                    value={optionA}
                    onChange={(e) => setOptionA(e.target.value)}
                    placeholder="e.g., Concise, Detailed, Beginner-friendly"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Format / Audience
                  </label>
                  <input
                    type="text"
                    value={optionB}
                    onChange={(e) => setOptionB(e.target.value)}
                    placeholder="e.g., Bullet points, Executive brief, Quiz"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Your Input
            </label>
            <textarea
              rows={7}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={activeTool.input_placeholder}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 resize-y"
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setInputText('');
                setOutput('');
                setError(null);
              }}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Clear
            </button>
            {isRunning ? (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-medium transition-colors"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!inputText.trim()}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4" />
                <span>Generate Output</span>
              </button>
            )}
          </div>
        </form>

        {/* Output Panel */}
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 min-h-[360px] flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
              Generated Result
            </h3>
            <div className="flex items-center gap-2">
              {output && (
                <>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onContinueInChat(inputText, output, activeTool.name)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 transition-opacity"
                  >
                    <span>Continue in Chat</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex-1 pt-4 overflow-y-auto">
            {error && (
              <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-sm text-rose-700 dark:text-rose-200 mb-3">
                {error}
              </div>
            )}
            {output ? (
              <MarkdownRenderer content={output} />
            ) : (
              <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center text-slate-400 dark:text-slate-500 px-4">
                <Sparkles className="w-8 h-8 mb-2 opacity-50" />
                <p className="text-sm">
                  {isRunning
                    ? 'Generating with AMI\'S AI...'
                    : 'Enter your prompt on the left and click Generate Output.'}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
