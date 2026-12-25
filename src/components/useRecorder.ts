import { useCallback, useEffect, useRef, useState } from 'react';

/** Saaras accepts up to 30 seconds in one request. */
const MAX_MS = 28_000;
/** Peak level, 0 to 1, below which a clip holds no speech. Transcribing silence invents words. */
const SILENCE = 0.02;
const FORMATS = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];

export function useRecorder(onDone: (clip: Blob | null) => void, onBlocked: () => void) {
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  const stop = useCallback(() => {
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);

  const start = useCallback(async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      onBlocked();
      return;
    }
    const mimeType = FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
    const r = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const parts: Blob[] = [];
    const context = new AudioContext();
    const meter = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(meter);
    const wave = new Float32Array(meter.fftSize);
    let peak = 0;
    const sample = setInterval(() => {
      meter.getFloatTimeDomainData(wave);
      for (const v of wave) peak = Math.max(peak, Math.abs(v));
    }, 40);
    r.ondataavailable = (e) => e.data.size && parts.push(e.data);
    r.onstop = () => {
      clearTimeout(timer.current);
      clearInterval(sample);
      // A suspended meter reads zero for everyone, so only a running one may reject a clip.
      const silent = context.state === 'running' && peak < SILENCE;
      void context.close();
      stream.getTracks().forEach((t) => t.stop());
      setRecording(false);
      done.current(silent || !parts.length ? null : new Blob(parts, { type: r.mimeType.split(';')[0] }));
    };
    recorder.current = r;
    r.start();
    setRecording(true);
    timer.current = setTimeout(stop, MAX_MS);
  }, [onBlocked, stop]);

  useEffect(() => stop, [stop]);

  return { recording, start, stop };
}
