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
import { apiJson } from '../lib/api.ts';
import type { Personality, UserSettings } from '../types.ts';

interface VoiceConversationModalProps {
  isOpen: boolean;
  onClose: () => void;
  personality: Personality;
  settings: UserSettings;
  onUpdateSettings: (partial: Partial<UserSettings>) => void;
  onSendSpokenTurn: (spokenText: string) => Promise<string | null>;
  onInterruptStream?: () => void;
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
  personality,
  settings,
  onUpdateSettings,
  onSendSpokenTurn,
  onInterruptStream,
}) => {
  const [phase, setPhase] = useState<'idle' | 'listening' | 'thinking' | 'speaking'>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [manualFallbackMode, setManualFallbackMode] = useState(false);

  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const mutedRef = useRef(isMuted);
  mutedRef.current = isMuted;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const manualFallbackRef = useRef(manualFallbackMode);
  manualFallbackRef.current = manualFallbackMode;

  const recognitionRef = useRef<SpeechRecognitionType | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const cancelledRef = useRef(false);
  const speakingRunIdRef = useRef(0);

  useEffect(() => {
    if (isOpen) {
      cancelledRef.current = false;
      void beginListening();
    } else {
      stopEverything();
    }
    return () => stopEverything();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const stopAudioPlayback = () => {
    speakingRunIdRef.current += 1;
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.src = '';
      audioElRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  };

  const stopEverything = () => {
    cancelledRef.current = true;
    onInterruptStream?.();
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
    cancelledRef.current = false;
    setError(null);
    try {
      if (!micStreamRef.current) {
        await startMicMeter();
      }
    } catch (err) {
      setError(
        err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')
          ? 'Microphone permission was denied. Enable microphone access to use live voice conversation.'
          : err instanceof Error
            ? err.message
            : 'Could not access microphone.'
      );
      return;
    }

    const RecCtor = getSpeechRecognitionCtor();
    if (!RecCtor) {
      setManualFallbackMode(true);
      manualFallbackRef.current = true;
      startFallbackRecording();
      return;
    }

    setManualFallbackMode(false);
    manualFallbackRef.current = false;
    setPhase('listening');
    phaseRef.current = 'listening';
    setLiveTranscript('');

    const recognition = new RecCtor();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = settingsRef.current.language === 'en' ? 'en-US' : settingsRef.current.language;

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
        try {
          recognition.stop();
        } catch {
          // Ignore
        }
      } else if (ev.error !== 'aborted') {
        setManualFallbackMode(true);
        manualFallbackRef.current = true;
        startFallbackRecording();
      }
    };

    recognition.onend = () => {
      if (cancelledRef.current) return;
      const spoken = finalSpoken.trim();
      if (spoken && phaseRef.current === 'listening' && !mutedRef.current) {
        void handleSpokenTurn(spoken);
      } else if (phaseRef.current === 'listening' && !mutedRef.current) {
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
      manualFallbackRef.current = true;
      startFallbackRecording();
    }
  };

  const startFallbackRecording = () => {
    if (!micStreamRef.current) return;
    cancelledRef.current = false;
    setPhase('listening');
    phaseRef.current = 'listening';
    setLiveTranscript('Listening... click "Send Spoken Turn" when finished speaking.');
    recordedChunksRef.current = [];
    const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
    const rec = new MediaRecorder(micStreamRef.current, { mimeType });
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) recordedChunksRef.current.push(e.data);
    };
    rec.onstop = async () => {
      if (cancelledRef.current) return;
      const blob = new Blob(recordedChunksRef.current, { type: mimeType });
      if (blob.size < 400) {
        setPhase('idle');
        return;
      }
      setPhase('thinking');
      phaseRef.current = 'thinking';
      try {
        const form = new FormData();
        form.append('audio', new File([blob], 'voice-turn.webm', { type: mimeType }));
        const res = await apiJson<{ transcript: string }>('/api/audio/transcribe', {
          method: 'POST',
          body: form,
        });
        if (res.transcript?.trim() && !cancelledRef.current) {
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
      // Ignore
    }

    setPhase('thinking');
    phaseRef.current = 'thinking';
    setLiveTranscript(spokenText);

    try {
      const assistantReply = await onSendSpokenTurn(spokenText);
      if (cancelledRef.current || !assistantReply || !assistantReply.trim()) {
        setPhase('idle');
        return;
      }

      if (settingsRef.current.autoSpeakVoice) {
        await speakReply(assistantReply);
      } else if (!mutedRef.current && !manualFallbackRef.current) {
        await beginListening();
      } else {
        setPhase('idle');
      }
    } catch (err) {
      if (!cancelledRef.current) {
        setError(err instanceof Error ? err.message : 'Voice conversation turn failed.');
      }
      setPhase('idle');
    }
  };

  const speakReply = async (text: string) => {
    if (cancelledRef.current) return;
    const runId = ++speakingRunIdRef.current;
    setPhase('speaking');
    phaseRef.current = 'speaking';

    const finishSpeaking = () => {
      if (cancelledRef.current || speakingRunIdRef.current !== runId) {
        return;
      }
      if (phaseRef.current === 'speaking' && !mutedRef.current && !manualFallbackRef.current) {
        void beginListening();
      } else {
        setPhase('idle');
      }
    };

    try {
      const token =
        window.localStorage.getItem('amis_ai_session_token') ||
        window.sessionStorage.getItem('amis_ai_session_token') ||
        '';
      const wsId =
        window.localStorage.getItem('amis_ai_workspace_id') ||
        window.sessionStorage.getItem('amis_ai_workspace_id') ||
        '';
      const res = await fetch('/api/audio/tts', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(wsId ? { 'X-AMI-Workspace': wsId } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          text,
          voiceName: settingsRef.current.voiceName,
          personalityId: personality.id,
        }),
      });

      const ttsContentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ttsContentType.includes('audio')) throw new Error('TTS request failed');

      const wavBlob = await res.blob();
      if (cancelledRef.current || speakingRunIdRef.current !== runId) return;

      const url = URL.createObjectURL(wavBlob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audio.playbackRate = settingsRef.current.voiceSpeed;
      audio.volume = mutedRef.current ? 0 : settingsRef.current.voiceVolume;
      audioElRef.current = audio;

      await new Promise<void>((resolve) => {
        audio.onended = () => resolve();
        audio.onerror = () => resolve();
        audio.play().catch(() => resolve());
      });

      if (speakingRunIdRef.current !== runId) return;
      stopAudioPlayback();
      speakingRunIdRef.current = runId;
      finishSpeaking();
    } catch {
      if (cancelledRef.current || speakingRunIdRef.current !== runId) return;
      if ('speechSynthesis' in window) {
        const utter = new SpeechSynthesisUtterance(text.replace(/[*_`#]/g, ''));
        utter.rate = settingsRef.current.voiceSpeed;
        utter.volume = mutedRef.current ? 0 : settingsRef.current.voiceVolume;
        utter.onend = () => finishSpeaking();
        utter.onerror = () => finishSpeaking();
        window.speechSynthesis.speak(utter);
      } else {
        finishSpeaking();
      }
    }
  };

  const handleInterrupt = () => {
    onInterruptStream?.();
    stopAudioPlayback();
    void beginListening();
  };

  const toggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    mutedRef.current = next;
    if (audioElRef.current) {
      audioElRef.current.volume = next ? 0 : settingsRef.current.voiceVolume;
    }
    if (!next && phaseRef.current === 'listening' && !manualFallbackRef.current) {
      try {
        recognitionRef.current?.start();
      } catch {
        // Ignore if already active
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div className="border-t border-sky-200/80 dark:border-blue-900/60 bg-gradient-to-r from-[#E6F6FF] via-[#F4EEFF] to-[#FFEAF4] dark:from-[#10182B] dark:via-[#141A30] dark:to-[#181326] px-4 py-3 shrink-0">
      <div className="max-w-3xl mx-auto space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Status Orb + Phase Indicator */}
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-transform duration-150 text-white shadow-sm shrink-0 ${
                phase === 'speaking'
                  ? 'bg-gradient-to-tr from-teal-500 to-sky-500'
                  : phase === 'listening'
                    ? 'bg-gradient-to-tr from-sky-500 to-violet-500'
                    : phase === 'thinking'
                      ? 'bg-gradient-to-tr from-violet-500 to-pink-500 animate-pulse'
                      : 'bg-gradient-to-tr from-sky-500 to-teal-500'
              }`}
              style={{
                transform: phase === 'listening' ? `scale(${1 + micLevel * 0.25})` : 'scale(1)',
              }}
            >
              {phase === 'speaking' ? (
                <Volume2 className="w-5 h-5" />
              ) : isMuted ? (
                <MicOff className="w-5 h-5" />
              ) : (
                <Radio className="w-5 h-5" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  Live Voice · {personality.name}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ${
                    phase === 'listening'
                      ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-200'
                      : phase === 'speaking'
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-200'
                        : phase === 'thinking'
                          ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-200'
                          : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {phase === 'idle' && 'Ready'}
                  {phase === 'listening' && (isMuted ? 'Muted' : 'Listening')}
                  {phase === 'thinking' && 'Thinking...'}
                  {phase === 'speaking' && 'Speaking'}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 truncate mt-0.5">
                {liveTranscript
                  ? `"${liveTranscript}"`
                  : 'Chat stays visible above — press Start Speaking to talk naturally.'}
              </p>
            </div>
          </div>

          {/* Live Voice Controls */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {phase === 'idle' ? (
              <button
                type="button"
                onClick={beginListening}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Start Speaking</span>
              </button>
            ) : (
              <>
                {manualFallbackMode && phase === 'listening' && (
                  <button
                    type="button"
                    onClick={finishFallbackRecording}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors"
                  >
                    <span>Send Spoken Turn</span>
                  </button>
                )}
                {(phase === 'speaking' || phase === 'thinking') && (
                  <button
                    type="button"
                    onClick={handleInterrupt}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium transition-colors"
                  >
                    <Hand className="w-3.5 h-3.5" />
                    <span>Interrupt</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={toggleMute}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                >
                  {isMuted ? <VolumeX className="w-3.5 h-3.5 text-rose-500" /> : <Mic className="w-3.5 h-3.5" />}
                  <span>{isMuted ? 'Unmute' : 'Mute'}</span>
                </button>
                <button
                  type="button"
                  onClick={stopEverything}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium transition-colors"
                >
                  <PhoneOff className="w-3.5 h-3.5" />
                  <span>Stop</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                stopEverything();
                onClose();
              }}
              title="Exit Live Voice"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white text-xs font-medium transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Exit</span>
            </button>
          </div>
        </div>

        {/* Inline compact voice & speed strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-600 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <label htmlFor="live-voice-select" className="font-medium">
              Voice:
            </label>
            <select
              id="live-voice-select"
              value={settings.voiceName}
              onChange={(e) =>
                onUpdateSettings({ voiceName: e.target.value as UserSettings['voiceName'] })
              }
              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-[11px]"
            >
              <option value="Kore">Kore (Warm)</option>
              <option value="Puck">Puck (Bright)</option>
              <option value="Charon">Charon (Deep)</option>
              <option value="Fenrir">Fenrir (Crisp)</option>
              <option value="Zephyr">Zephyr (Gentle)</option>
            </select>
          </div>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5">
              <span>Speed:</span>
              <input
                type="range"
                min="0.7"
                max="1.5"
                step="0.05"
                value={settings.voiceSpeed}
                onChange={(e) => onUpdateSettings({ voiceSpeed: Number(e.target.value) })}
                className="w-20 accent-blue-600"
              />
              <span className="font-mono tabular-nums">{settings.voiceSpeed.toFixed(2)}x</span>
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.autoSpeakVoice}
                onChange={(e) => onUpdateSettings({ autoSpeakVoice: e.target.checked })}
                className="w-3.5 h-3.5 accent-blue-600"
              />
              <span>Spoken replies</span>
            </label>
          </div>
        </div>

        {error && (
          <div className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-200">
            {error}
          </div>
        )}
      </div>
    </div>
  );
};
