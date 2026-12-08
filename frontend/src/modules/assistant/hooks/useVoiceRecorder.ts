import { useCallback, useEffect, useRef, useState } from 'react';
import { useClear } from '../../../hooks/useClear';

export interface RecordedAudio {
  blob: Blob;
  mimeType: string;
  durationSec: number;
}

const MAX_RECORDING_SECONDS = 90;

const pickSupportedMimeType = (): string => {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
};

export const useVoiceRecorder = () => {
  const [isRecording, setIsRecording] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [recorderError, setRecorderError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const resolveStopRef = useRef<((audio: RecordedAudio | null) => void) | null>(null);
  const canceledRef = useRef(false);

  const clearRecorderError = useCallback(() => setRecorderError(null), []);
  useClear({ message: recorderError, clearMessage: clearRecorderError, time: 5000 });

  const cleanupMedia = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    mediaRecorderRef.current = null;
    chunksRef.current = [];
    setIsRecording(false);
    setDurationSec(0);
  }, []);

  useEffect(() => {
    return () => {
      canceledRef.current = true;
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== 'inactive'
      ) {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore stop errors during unmount
        }
      }
      cleanupMedia();
    };
  }, [cleanupMedia]);

  const isSupported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  const startRecording = useCallback(async () => {
    if (!isSupported) {
      setRecorderError(
        'Tu navegador no soporta grabación de audio. Podés escribir el mensaje.'
      );
      return false;
    }

    setRecorderError(null);
    canceledRef.current = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredMime = pickSupportedMimeType();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const elapsed = Math.max(
          1,
          Math.round((Date.now() - startedAtRef.current) / 1000)
        );
        const finalMime =
          recorder.mimeType || preferredMime || 'audio/webm';
        const blob =
          !canceledRef.current && chunksRef.current.length > 0
            ? new Blob(chunksRef.current, { type: finalMime })
            : null;

        const resolver = resolveStopRef.current;
        resolveStopRef.current = null;
        cleanupMedia();

        if (resolver) {
          resolver(
            blob && blob.size > 0
              ? { blob, mimeType: finalMime, durationSec: elapsed }
              : null
          );
        }
      };

      mediaRecorderRef.current = recorder;
      startedAtRef.current = Date.now();
      recorder.start(250);
      setIsRecording(true);
      setDurationSec(0);

      timerRef.current = window.setInterval(() => {
        const secs = Math.floor((Date.now() - startedAtRef.current) / 1000);
        setDurationSec(secs);
        if (secs >= MAX_RECORDING_SECONDS && mediaRecorderRef.current?.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
      }, 500);

      return true;
    } catch {
      cleanupMedia();
      setRecorderError(
        'No se pudo acceder al micrófono. Revisá los permisos del navegador.'
      );
      return false;
    }
  }, [cleanupMedia, isSupported]);

  const stopAndGetAudio = useCallback((): Promise<RecordedAudio | null> => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      cleanupMedia();
      return Promise.resolve(null);
    }

    canceledRef.current = false;
    return new Promise<RecordedAudio | null>((resolve) => {
      resolveStopRef.current = resolve;
      recorder.stop();
    });
  }, [cleanupMedia]);

  const cancelRecording = useCallback(() => {
    canceledRef.current = true;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      cleanupMedia();
    }
  }, [cleanupMedia]);

  return {
    isSupported,
    isRecording,
    durationSec,
    recorderError,
    startRecording,
    stopAndGetAudio,
    cancelRecording,
    clearRecorderError,
  };
};
