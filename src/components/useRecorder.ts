import { useCallback, useEffect, useRef, useState } from 'react';

/** Saaras accepts up to 30 seconds in one request. */
const MAX_MS = 28_000;
/** Peak level, 0 to 1, below which a clip holds no speech. Transcribing silence invents words. */
const SILENCE = 0.02;
const FORMATS = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];

/** One recording at a time, from the tap on the microphone, through the browser asking permission, to the last word. */
export function useRecorder(onBlocked: () => void) {
  const [state, setState] = useState<'off' | 'starting' | 'on'>('off');
  /** The recording that counts. A cancelled one finds another number here and stays quiet. */
  const session = useRef(0);
  const active = useRef<{ recorder: MediaRecorder | null } | null>(null);
  /** How loud the voice is right now, 0 to 1. Read while drawing, so it never re-renders the page. */
  const level = useRef(0);

  /** Throws the recording away, even one still waiting for permission. */
  const cancel = useCallback(() => {
    session.current++;
    const recorder = active.current?.recorder;
    active.current = null;
    setState('off');
    if (recorder?.state === 'recording') recorder.stop();
  }, []);

  const stop = useCallback(() => {
    const recorder = active.current?.recorder;
    if (!recorder) cancel();
    else if (recorder.state === 'recording') recorder.stop();
  }, [cancel]);

  /** `onDone` is given here, so the clip goes to whoever was on screen when the microphone was tapped. */
  const start = useCallback(async (onDone: (clip: Blob | null) => void) => {
    if (active.current) return;
    const mine: { recorder: MediaRecorder | null } = { recorder: null };
    active.current = mine;
    const id = ++session.current;
    setState('starting');
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const release = () => stream!.getTracks().forEach((t) => t.stop());
      if (session.current !== id) return release();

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
        const loudest = wave.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
        peak = Math.max(peak, loudest);
        level.current = Math.min(1, loudest * 2.5);
      }, 40);
      const limit = setTimeout(() => r.state === 'recording' && r.stop(), MAX_MS);
      r.ondataavailable = (e) => e.data.size && parts.push(e.data);
      r.onstop = () => {
        clearTimeout(limit);
        clearInterval(sample);
        // A suspended meter reads zero for everyone, so only a running one may reject a clip.
        const silent = context.state === 'running' && peak < SILENCE;
        void context.close();
        release();
        level.current = 0;
        if (session.current !== id) return;
        active.current = null;
        setState('off');
        onDone(silent || !parts.length ? null : new Blob(parts, { type: r.mimeType.split(';')[0] }));
      };
      r.start();
      mine.recorder = r;
      setState('on');
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      if (session.current !== id) return;
      active.current = null;
      setState('off');
      onBlocked();
    }
  }, [onBlocked]);

  useEffect(() => cancel, [cancel]);

  return { state, level, start, stop, cancel };
}
