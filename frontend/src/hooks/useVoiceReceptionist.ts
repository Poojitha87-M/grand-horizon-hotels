import { useCallback, useEffect, useRef, useState } from "react";
import {
  describeSpeechError,
  getSpeechRecognitionCtor,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  selectPreferredEnglishVoice,
  type SpeechRecognitionInstance,
} from "../lib/voice";

export type VoiceMode = "idle" | "listening" | "speaking";

interface UseVoiceReceptionistOptions {
  onFinalTranscript: (transcript: string) => void;
  autoSpeak: boolean;
}

export function useVoiceReceptionist({ onFinalTranscript, autoSpeak }: UseVoiceReceptionistOptions) {
  const [sttSupported] = useState(() => isSpeechRecognitionSupported());
  const [ttsSupported] = useState(() => isSpeechSynthesisSupported());
  const [voiceMode, setVoiceMode] = useState<VoiceMode>("idle");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [micLevel, setMicLevel] = useState(0); // real amplitude 0..1 from AnalyserNode
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speechRate, setSpeechRate] = useState(0.98);
  const [selectedVoiceName, setSelectedVoiceName] = useState<string>("");
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const finalBufferRef = useRef<string>("");
  const pendingInterimRef = useRef<string>("");
  const onFinalRef = useRef(onFinalTranscript);
  const manualStopRef = useRef(false);

  useEffect(() => {
    onFinalRef.current = onFinalTranscript;
  }, [onFinalTranscript]);

  // Load real browser voices for SpeechSynthesis
  useEffect(() => {
    if (!ttsSupported) return;
    const syncVoices = () => {
      const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("en"));
      setAvailableVoices(voices);
      setSelectedVoiceName((prev) => {
        if (prev && voices.some((v) => v.name === prev)) return prev;
        return selectPreferredEnglishVoice()?.name || voices[0]?.name || "";
      });
    };
    syncVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", syncVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.("voiceschanged", syncVoices);
    };
  }, [ttsSupported]);

  const stopAudioMeter = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const startAudioMeter = useCallback(async (expectedRecognition: SpeechRecognitionInstance) => {
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (recognitionRef.current !== expectedRecognition) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      mediaStreamRef.current = stream;
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const sample = () => {
        analyser.getByteTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i++) {
          const norm = (data[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / data.length);
        setMicLevel(Math.min(1, rms * 3.8));
        rafRef.current = requestAnimationFrame(sample);
      };
      rafRef.current = requestAnimationFrame(sample);
    } catch {
      // SpeechRecognition will emit the user-visible permission error cleanly
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    if (ttsSupported) {
      window.speechSynthesis.cancel();
    }
    setVoiceMode((prev) => (prev === "speaking" ? "idle" : prev));
  }, [ttsSupported]);

  const stopListening = useCallback((submitBuffered = true) => {
    manualStopRef.current = true;
    if (recognitionRef.current) {
      try {
        if (submitBuffered) {
          recognitionRef.current.stop();
        } else {
          finalBufferRef.current = "";
          pendingInterimRef.current = "";
          recognitionRef.current.abort();
        }
      } catch {
        // Ignore already-stopped recognition instance
      }
      recognitionRef.current = null;
    }
    stopAudioMeter();
    setVoiceMode((prev) => (prev === "listening" ? "idle" : prev));
    if (!submitBuffered) {
      setInterimTranscript("");
    }
  }, [stopAudioMeter]);

  const startListening = useCallback(async () => {
    setVoiceError(null);

    if (!sttSupported) {
      setVoiceError(
        "Voice recognition is not supported in this browser. Use Chrome, Edge, or Safari for microphone input, or type below."
      );
      return;
    }

    // Barge-in: immediately interrupt Alex if she/he is speaking
    stopSpeaking();
    stopListening(false);
    manualStopRef.current = false;
    finalBufferRef.current = "";
    pendingInterimRef.current = "";
    setInterimTranscript("");

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-IN";
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setVoiceMode("listening");
    };

    recognition.onresult = (event) => {
      let interim = "";
      let finals = finalBufferRef.current;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript || "";
        if (res.isFinal) {
          finals = `${finals} ${transcript}`.trim();
        } else {
          interim = `${interim} ${transcript}`.trim();
        }
      }
      finalBufferRef.current = finals;
      pendingInterimRef.current = interim;
      setInterimTranscript(`${finals} ${interim}`.trim());
    };

    recognition.onerror = (event) => {
      const msg = describeSpeechError(event.error);
      if (msg) setVoiceError(msg);
      if (event.error !== "no-speech" && event.error !== "aborted") {
        stopAudioMeter();
        setVoiceMode("idle");
      }
    };

    recognition.onend = () => {
      stopAudioMeter();
      setVoiceMode((prev) => (prev === "listening" ? "idle" : prev));
      const finals = finalBufferRef.current.trim();
      const trailingInterim = pendingInterimRef.current.trim();
      const captured = finals
        ? trailingInterim
          ? `${finals} ${trailingInterim}`
          : finals
        : trailingInterim;
      finalBufferRef.current = "";
      pendingInterimRef.current = "";
      setInterimTranscript("");
      recognitionRef.current = null;
      if (captured) {
        onFinalRef.current(captured);
      } else if (!manualStopRef.current) {
        // Silent end with no words
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      stopAudioMeter();
      setVoiceError("Could not start microphone capture. Check browser permissions and try again.");
      setVoiceMode("idle");
      return;
    }
    void startAudioMeter(recognition);
  }, [sttSupported, startAudioMeter, stopAudioMeter, stopListening, stopSpeaking]);

  const speak = useCallback(
    (text: string) => {
      if (!ttsSupported || !autoSpeak || !text.trim()) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "en-IN";
      utterance.rate = speechRate;
      const chosen =
        availableVoices.find((v) => v.name === selectedVoiceName) || selectPreferredEnglishVoice();
      if (chosen) utterance.voice = chosen;

      utterance.onstart = () => setVoiceMode("speaking");
      utterance.onend = () => setVoiceMode((prev) => (prev === "speaking" ? "idle" : prev));
      utterance.onerror = () => setVoiceMode((prev) => (prev === "speaking" ? "idle" : prev));

      window.speechSynthesis.speak(utterance);
    },
    [ttsSupported, autoSpeak, speechRate, availableVoices, selectedVoiceName]
  );

  const endSession = useCallback(() => {
    stopListening(false);
    stopSpeaking();
    setVoiceError(null);
    setInterimTranscript("");
  }, [stopListening, stopSpeaking]);

  useEffect(() => {
    return () => {
      stopListening(false);
      stopSpeaking();
    };
  }, [stopListening, stopSpeaking]);

  return {
    sttSupported,
    ttsSupported,
    voiceMode,
    interimTranscript,
    micLevel,
    voiceError,
    setVoiceError,
    availableVoices,
    selectedVoiceName,
    setSelectedVoiceName,
    speechRate,
    setSpeechRate,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
    endSession,
  };
}
