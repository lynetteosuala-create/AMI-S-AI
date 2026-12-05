import { Mic, Pause, Play, RefreshCw, RotateCcw, Send, Square, Trash2 } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { apiJson } from '../lib/api.ts';
import type { UploadedAttachment } from '../types.ts';

interface VoiceRecorderProps {
  onSendAudio: (params: {
    upload: UploadedAttachment;
    transcript: string;
    durationSec: number;
  }) => void;
  onCancel: () => void;
}

export const VoiceRecorder: React.FC<VoiceRecorderProps> = ({ onSendAudio, onCancel }) => {
  const [status, setStatus] = useState<'idle' | 'recording' | 'paused' | 'preview' | 'sending'>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeNotice, setTranscribeNotice] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const cleanupStreams = () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
  };

  useEffect(() => {
    startRecording();
    return () => {
      cleanupStreams();
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const drawWaveform = () => {
    const canvas = canvasRef.current;
    const analyser = analyserRef.current;
    if (!canvas || !analyser) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const render = () => {
      rafRef.current = requestAnimationFrame(render);
      analyser.getByteFrequencyData(dataArray);

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const barCount = 36;
      const barWidth = Math.max(3, Math.floor(canvas.width / (barCount * 1.6)));
      const gap = (canvas.width - barCount * barWidth) / Math.max(1, barCount - 1);

      for (let i = 0; i < barCount; i++) {
        const idx = Math.floor((i / barCount) * (bufferLength * 0.65));
        const val = dataArray[idx] || 0;
        const barHeight = Math.max(4, (val / 255) * (canvas.height - 6));
        const x = i * (barWidth + gap);
        const y = (canvas.height - barHeight) / 2;
        ctx.fillStyle = '#2563EB';
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, 3);
        ctx.fill();
      }
    };
    render();
  };

  const transcribeRecordedBlob = async (blob: Blob) => {
    setIsTranscribing(true);
    setTranscribeNotice(null);
    try {
      const ext = blob.type.includes('mp4') ? 'm4a' : 'webm';
      const file = new File([blob], `voice-message-${Date.now()}.${ext}`, {
        type: blob.type || 'audio/webm',
      });
      const transForm = new FormData();
      transForm.append('audio', file);
      const transRes = await apiJson<{ transcript: string }>('/api/audio/transcribe', {
        method: 'POST',
        body: transForm,
      });
      const text = (transRes.transcript || '').trim();
      setTranscript(text);
      if (!text) {
        setTranscribeNotice('No clear speech detected. You can type or edit your message below before sending.');
      }
    } catch (err) {
      setTranscribeNotice(
        err instanceof Error
          ? `${err.message} You can still type your message below or send the audio clip directly.`
          : 'Could not transcribe audio automatically. You can type your message below or send the audio clip.'
      );
    } finally {
      setIsTranscribing(false);
    }
  };

  const startRecording = async () => {
    setError(null);
    setTranscript('');
    setTranscribeNotice(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError('Audio recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      source.connect(analyser);
      analyserRef.current = analyser;

      const mimeType =
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : 'audio/webm';

      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onerror = () => {
        setError('A microphone recording error occurred. Please try again.');
        cleanupStreams();
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const url = URL.createObjectURL(blob);
        setAudioBlob(blob);
        setAudioUrl(url);
        setStatus('preview');
        cleanupStreams();
        void transcribeRecordedBlob(blob);
      };

      recorder.start(250);
      setElapsedSec(0);
      setStatus('recording');
      drawWaveform();

      timerRef.current = window.setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      const msg =
        err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')
          ? 'Microphone permission was denied. Please allow microphone access in your browser settings and try again.'
          : err instanceof Error && err.name === 'NotFoundError'
            ? 'No microphone was found on this device.'
            : 'Unable to access microphone. Please check your audio device.';
      setError(msg);
    }
  };

  const handlePauseResume = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;
    if (status === 'recording' && recorder.state === 'recording') {
      recorder.pause();
      if (timerRef.current) window.clearInterval(timerRef.current);
      setStatus('paused');
    } else if (status === 'paused' && recorder.state === 'paused') {
      recorder.resume();
      timerRef.current = window.setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
      setStatus('recording');
    }
  };

  const handleStop = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
  };

  const handleReRecord = () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl(null);
    setAudioBlob(null);
    setTranscript('');
    setTranscribeNotice(null);
    setIsPlayingPreview(false);
    startRecording();
  };

  const togglePreviewPlay = () => {
    const el = previewAudioRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
      setIsPlayingPreview(true);
    } else {
      el.pause();
      setIsPlayingPreview(false);
    }
  };

  const handleSend = async () => {
    if (!audioBlob || status === 'sending') return;
    setStatus('sending');
    setError(null);
    try {
      const ext = audioBlob.type.includes('mp4') ? 'm4a' : 'webm';
      const file = new File([audioBlob], `voice-message-${Date.now()}.${ext}`, {
        type: audioBlob.type || 'audio/webm',
      });

      const form = new FormData();
      form.append('file', file);
      const uploaded = await apiJson<{ upload: UploadedAttachment }>('/api/uploads', {
        method: 'POST',
        body: form,
      });

      let finalTranscript = transcript.trim();
      if (!finalTranscript && !isTranscribing) {
        try {
          const transForm = new FormData();
          transForm.append('audio', file);
          const transRes = await apiJson<{ transcript: string }>('/api/audio/transcribe', {
            method: 'POST',
            body: transForm,
          });
          finalTranscript = (transRes.transcript || '').trim();
        } catch {
          finalTranscript = '[Voice message attached]';
        }
      }

      onSendAudio({
        upload: uploaded.upload,
        transcript: finalTranscript || '[Voice message attached]',
        durationSec: elapsedSec,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send audio message.');
      setStatus('preview');
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60)
      .toString()
      .padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  if (error) {
    return (
      <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-700 dark:text-rose-200">
        <span>{error}</span>
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-800 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 transition-colors shrink-0"
        >
          Close
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3 px-4 py-3 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
              status === 'recording'
                ? 'bg-rose-600 text-white animate-pulse'
                : 'bg-blue-600 text-white'
            }`}
          >
            <Mic className="w-4 h-4" />
          </div>

          {status === 'recording' || status === 'paused' ? (
            <>
              <div className="flex flex-col min-w-[100px]">
                <span className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <span
                    className={`inline-block w-2 h-2 rounded-full ${
                      status === 'recording' ? 'bg-rose-500 animate-ping' : 'bg-amber-500'
                    }`}
                  />
                  {status === 'paused' ? 'Paused' : 'Recording'}
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {formatTimer(elapsedSec)}
                </span>
              </div>
              <canvas
                ref={canvasRef}
                width={220}
                height={32}
                className="hidden sm:block h-8 w-52 max-w-full"
              />
            </>
          ) : (
            <div className="flex items-center gap-3 min-w-0 flex-1">
              {audioUrl && (
                <audio
                  ref={previewAudioRef}
                  src={audioUrl}
                  onEnded={() => setIsPlayingPreview(false)}
                  className="hidden"
                />
              )}
              <button
                type="button"
                onClick={togglePreviewPlay}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
              >
                {isPlayingPreview ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPlayingPreview ? 'Pause' : 'Preview'}</span>
              </button>
              <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                {formatTimer(elapsedSec)}
              </span>
              {isTranscribing && (
                <span className="inline-flex items-center gap-1.5 text-xs text-blue-600 dark:text-blue-400">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Transcribing speech...</span>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {(status === 'recording' || status === 'paused') && (
            <>
              <button
                type="button"
                onClick={handlePauseResume}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
              >
                {status === 'paused' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                <span>{status === 'paused' ? 'Resume' : 'Pause'}</span>
              </button>
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 transition-opacity"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop &amp; Transcribe</span>
              </button>
            </>
          )}

          {(status === 'preview' || status === 'sending') && (
            <>
              <button
                type="button"
                onClick={handleReRecord}
                disabled={status === 'sending'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Re-record</span>
              </button>
              <button
                type="button"
                onClick={handleSend}
                disabled={status === 'sending' || isTranscribing}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 transition-colors disabled:opacity-60"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{status === 'sending' ? 'Sending...' : 'Send to AI'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              cleanupStreams();
              onCancel();
            }}
            title="Cancel and discard recording"
            className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {(status === 'preview' || status === 'sending') && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <label htmlFor="voice-transcript-editor" className="font-medium">
              Review or edit recognized text before sending:
            </label>
            {audioBlob && !isTranscribing && (
              <button
                type="button"
                onClick={() => transcribeRecordedBlob(audioBlob)}
                className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
              >
                Re-transcribe
              </button>
            )}
          </div>
          <textarea
            id="voice-transcript-editor"
            rows={2}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder={
              isTranscribing
                ? 'Converting speech to text...'
                : 'Your transcribed speech will appear here—edit freely before sending...'
            }
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          />
          {transcribeNotice && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300">{transcribeNotice}</p>
          )}
        </div>
      )}
    </div>
  );
};
