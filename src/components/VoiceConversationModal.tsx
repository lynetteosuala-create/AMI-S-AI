import {
  Hand,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { apiJson, getSessionToken, getWorkspaceId, streamSse } from '../lib/api.ts';
import type { Personality, UserSettings } from '../types.ts';

interface VoiceTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

interface VoiceConversationModalProps {
  isOpen: boolean;
  onClose: () => void;
  conversationId: string | null;
  onConversationCreated: (id: string) => void;
  personality: Personality;
  customPersonalityPrompt: string;
  settings: UserSettings;
  onUpdateSettings: (partial: Partial<UserSettings>) => void;
}

type SpeechRecognitionType = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export const VoiceConversationModal: React.FC<VoiceConversationModalProps> = ({
  isOpen,
  onClose,
  conversationId,
  onConversationCreated,
  personality,
  customPersonalityPrompt,
  settings,
  onUpdateSettings,
}) => {
  const [phase, setPhase] = useState<'idle' | 'listening' | 'thinking' | 'speaking'>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [turns, setTurns] = useState<VoiceTurn[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [manualFallbackMode, setManualFallbackMode] = useState(false);

  const activeConvIdRef = useRef<string | null>(conversationId);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const mutedRef = useRef(isMuted);
  mutedRef.current = isMuted;

  const recognitionRef = useRef<SpeechRecognitionType | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    activeConvIdRef.current = conversationId;
  }, [conversationId]);

  useEffect(() => {
    if (!isOpen) {
      stopEverything();
    }
    return () => stopEverything();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const stopAudioPlayback = () => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.src = '';
      audioElRef.current = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  };

  const stopEverything = () => {
    abortRef.current?.abort();
    stopAudioPlayback();
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore
    }
    recognitionRef.current = null;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    if (analyserRafRef.current) cancelAnimationFrame(analyserRafRef.current);
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
    setPhase('idle');
    setMicLevel(0);
  };

  const startMicMeter = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone access is not supported in this browser.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    micStreamRef.current = stream;

    const ctx = new AudioContext();
    audioCtxRef.current = ctx;
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 64;
    src.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    const tick = () => {
      analyserRafRef.current = requestAnimationFrame(tick);
      if (mutedRef.current) {
        setMicLevel(0);
        return;
      }
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      setMicLevel(Math.min(1, sum / (data.length * 140)));
    };
    tick();
    return stream;
  };

  const getSpeechRecognitionCtor = (): (new () => SpeechRecognitionType) | null => {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionType;
      webkitSpeechRecognition?: new () => SpeechRecognitionType;
    };
    return w.SpeechRecognition || w.webkitSpeechRecognition || null;
  };

  const beginListening = async () => {
    setError(null);
    try {
      if (!micStreamRef.current) {
        await startMicMeter();
      }
    } catch (err) {
      setError(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Enable microphone access to use voice conversation.'
          : err instanceof Error
            ? err.message
            : 'Could not access microphone.'
      );
      return;
    }

    const RecCtor = getSpeechRecognitionCtor();
    if (!RecCtor) {
      // Fallback: push-to-talk / manual record with Gemini 3.5 Transcribe
      setManualFallbackMode(true);
      startFallbackRecording();
      return;
    }

    setManualFallbackMode(false);
    setPhase('listening');
    setLiveTranscript('');

    const recognition = new RecCtor();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = settings.language === 'en' ? 'en-US' : settings.language;

    let finalSpoken = '';

    recognition.onresult = (event) => {
      if (mutedRef.current) return;
      let interim = '';
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript || '';
        if (res.isFinal) {
          finalSpoken += transcript + ' ';
        } else {
          interim += transcript;
        }
      }
      setLiveTranscript((finalSpoken + interim).trim());
    };

    recognition.onerror = (ev) => {
      if (ev.error === 'not-allowed') {
        setError('Microphone permission denied.');
        stopEverything();
      } else if (ev.error === 'no-speech' && phaseRef.current === 'listening' && !mutedRef.current) {
        // Restart quietly if still in listening mode
        try {
          recognition.stop();
        } catch {
          // ignore
        }
      } else if (ev.error !== 'aborted') {
        setManualFallbackMode(true);
        startFallbackRecording();
      }
    };

    recognition.onend = () => {
      const spoken = finalSpoken.trim();
      if (spoken && phaseRef.current === 'listening' && !mutedRef.current) {
        handleSpokenTurn(spoken);
      } else if (phaseRef.current === 'listening' && !mutedRef.current) {
        // Continue listening
        try {
          recognition.start();
        } catch {
          // Ignore restart race
        }
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setManualFallbackMode(true);
      startFallbackRecording();
    }
  };

  const startFallbackRecording = () => {
    if (!micStreamRef.current) return;
    setPhase('listening');
    setLiveTranscript('Listening... click "Send Spoken Turn" when finished speaking.');
    recordedChunksRef.current = [];
    const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
    const rec = new MediaRecorder(micStreamRef.current, { mimeType });
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) recordedChunksRef.current.push(e.data);
    };
    rec.onstop = async () => {
      const blob = new Blob(recordedChunksRef.current, { type: mimeType });
      if (blob.size < 400) return;
      setPhase('thinking');
      try {
        const form = new FormData();
        form.append('audio', new File([blob], 'voice-turn.webm', { type: mimeType }));
        const res = await apiJson<{ transcript: string }>('/api/audio/transcribe', {
          method: 'POST',
          body: form,
        });
        if (res.transcript?.trim()) {
          await handleSpokenTurn(res.transcript.trim());
        } else {
          setPhase('idle');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Transcription failed.');
        setPhase('idle');
      }
    };
    mediaRecorderRef.current = rec;
    rec.start(250);
  };

  const finishFallbackRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleSpokenTurn = async (spokenText: string) => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }

    setPhase('thinking');
    setLiveTranscript(spokenText);
    setTurns((prev) => [
      ...prev,
      {
        id: `u_${Date.now()}`,
        role: 'user',
        text: spokenText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;
    let assistantReply = '';

    try {
      if (!activeConvIdRef.current) {
        const created = await apiJson<{ conversation: { id: string } }>('/api/conversations', {
          method: 'POST',
          body: JSON.stringify({
            title: spokenText.slice(0, 48) || 'Voice Conversation',
            personalityId: personality.id,
            customPersonalityPrompt,
          }),
        });
        activeConvIdRef.current = created.conversation.id;
        onConversationCreated(created.conversation.id);
      }

      const userMessageId = crypto.randomUUID();
      await streamSse(
        '/api/chat/stream',
        {
          conversationId: activeConvIdRef.current,
          message: spokenText,
          userMessageId,
          personalityId: personality.id,
          customPersonalityPrompt,
        },
        {
          signal: controller.signal,
          onEvent: (ev) => {
            if (ev.type === 'meta' && typeof ev.conversationId === 'string') {
              activeConvIdRef.current = ev.conversationId;
              onConversationCreated(ev.conversationId);
            } else if (ev.type === 'chunk' && typeof ev.text === 'string') {
              assistantReply += ev.text;
            } else if (ev.type === 'error') {
              throw new Error(String(ev.error || 'AI error'));
            }
          },
        }
      );

      if (!assistantReply.trim() || controller.signal.aborted) {
        setPhase('idle');
        return;
      }

      setTurns((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: assistantReply,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);

      if (settings.autoSpeakVoice) {
        await speakReply(assistantReply);
      } else {
        setPhase('idle');
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Voice response failed.');
      }
      setPhase('idle');
    }
  };

  const speakReply = async (text: string) => {
    setPhase('speaking');
    try {
      const token = getSessionToken();
      const res = await fetch('/api/audio/tts', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          'X-AMI-Workspace': getWorkspaceId(),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          text,
          voiceName: settings.voiceName,
          personalityId: personality.id,
        }),
      });

      if (!res.ok) throw new Error('TTS request failed');

      const wavBlob = await res.blob();
      const url = URL.createObjectURL(wavBlob);
      const audio = new Audio(url);
      audio.playbackRate = settings.voiceSpeed;
      audio.volume = settings.voiceVolume;
      audioElRef.current = audio;

      await new Promise<void>((resolve) => {
        audio.onended = () => {
          URL.revokeObjectURL(url);
          resolve();
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          resolve();
        };
        audio.play().catch(() => resolve());
      });

      if (phaseRef.current === 'speaking' && !mutedRef.current && !manualFallbackMode) {
        beginListening();
      } else {
        setPhase('idle');
      }
    } catch {
      // Browser speechSynthesis fallback if Gemini TTS unavailable
      if ('speechSynthesis' in window) {
        const utter = new SpeechSynthesisUtterance(text.replace(/[*_`#]/g, ''));
        utter.rate = settings.voiceSpeed;
        utter.volume = settings.voiceVolume;
        utter.onend = () => {
          if (phaseRef.current === 'speaking' && !mutedRef.current && !manualFallbackMode) {
            beginListening();
          } else {
            setPhase('idle');
          }
        };
        window.speechSynthesis.speak(utter);
      } else {
        setPhase('idle');
      }
    }
  };

  const handleInterrupt = () => {
    abortRef.current?.abort();
    stopAudioPlayback();
    beginListening();
  };

  const toggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    if (audioElRef.current) {
      audioElRef.current.volume = next ? 0 : settings.voiceVolume;
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Live Voice Conversation
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {personality.name} · Voice: {settings.voiceName}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopEverything();
              onClose();
            }}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Acoustic Visualizer + Live Transcript */}
        <div className="p-6 flex flex-col items-center text-center border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
          <div className="relative flex items-center justify-center my-3">
            <div
              className="w-28 h-28 rounded-full flex items-center justify-center transition-transform duration-150 border border-blue-300/60 dark:border-blue-700/60 bg-gradient-to-br from-blue-600 to-sky-500 text-white shadow-lg"
              style={{
                transform: `scale(${1 + micLevel * 0.28})`,
              }}
            >
              {phase === 'speaking' ? (
                <Volume2 className="w-10 h-10" />
              ) : isMuted ? (
                <MicOff className="w-10 h-10" />
              ) : (
                <Radio className="w-10 h-10" />
              )}
            </div>
          </div>

          <p className="text-sm font-medium text-slate-900 dark:text-white mt-2">
            {phase === 'idle' && 'Ready when you are. Press Start Conversation to talk.'}
            {phase === 'listening' && (isMuted ? 'Microphone muted' : 'Listening... speak naturally')}
            {phase === 'thinking' && `${personality.name} is thinking...`}
            {phase === 'speaking' && `${personality.name} is speaking...`}
          </p>

          {liveTranscript && (
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 max-w-lg line-clamp-3">
              &ldquo;{liveTranscript}&rdquo;
            </p>
          )}

          {error && (
            <div className="mt-3 px-4 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-200">
              {error}
            </div>
          )}

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-center gap-2.5 mt-5">
            {phase === 'idle' ? (
              <button
                type="button"
                onClick={beginListening}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors"
              >
                <Mic className="w-4 h-4" />
                <span>Start Conversation</span>
              </button>
            ) : (
              <>
                {manualFallbackMode && phase === 'listening' && (
                  <button
                    type="button"
                    onClick={finishFallbackRecording}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors"
                  >
                    <span>Send Spoken Turn</span>
                  </button>
                )}
                {phase === 'speaking' && (
                  <button
                    type="button"
                    onClick={handleInterrupt}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-medium transition-colors"
                  >
                    <Hand className="w-4 h-4" />
                    <span>Interrupt</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={toggleMute}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                >
                  {isMuted ? <VolumeX className="w-4 h-4 text-rose-500" /> : <Mic className="w-4 h-4" />}
                  <span>{isMuted ? 'Unmute' : 'Mute'}</span>
                </button>
                <button
                  type="button"
                  onClick={stopEverything}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-medium transition-colors"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>Stop</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Voice Controls Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 text-xs">
          <div>
            <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">AI Voice</label>
            <select
              value={settings.voiceName}
              onChange={(e) =>
                onUpdateSettings({ voiceName: e.target.value as UserSettings['voiceName'] })
              }
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            >
              <option value="Kore">Kore (Balanced & Warm)</option>
              <option value="Puck">Puck (Bright & Expressive)</option>
              <option value="Charon">Charon (Deep & Calm)</option>
              <option value="Fenrir">Fenrir (Crisp & Bold)</option>
              <option value="Zephyr">Zephyr (Gentle & Airy)</option>
            </select>
          </div>
          <div>
            <label className="flex justify-between font-medium text-slate-600 dark:text-slate-300 mb-1">
              <span>Speed</span>
              <span className="font-mono tabular-nums">{settings.voiceSpeed.toFixed(2)}x</span>
            </label>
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
            <label className="flex justify-between font-medium text-slate-600 dark:text-slate-300 mb-1">
              <span>Volume</span>
              <span className="font-mono tabular-nums">{Math.round(settings.voiceVolume * 100)}%</span>
            </label>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={settings.voiceVolume}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUpdateSettings({ voiceVolume: v });
                if (audioElRef.current) audioElRef.current.volume = v;
              }}
              className="w-full accent-blue-600"
            />
          </div>
        </div>

        {/* Voice History */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3 min-h-[160px]">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Voice Conversation History
          </p>
          {turns.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-4 text-center">
              Your spoken conversation turns will appear here and sync automatically to your chat history.
            </p>
          ) : (
            turns.map((t) => (
              <div
                key={t.id}
                className={`p-3 rounded-xl text-sm ${
                  t.role === 'user'
                    ? 'bg-blue-50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 ml-8'
                    : 'bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 mr-8'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  <span className="font-semibold">
                    {t.role === 'user' ? 'You' : personality.name}
                  </span>
                  <span className="font-mono tabular-nums">{t.timestamp}</span>
                </div>
                <p className="text-slate-800 dark:text-slate-100 leading-relaxed">{t.text}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
