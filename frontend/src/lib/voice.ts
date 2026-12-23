/**
 * Browser Web Speech API helpers (real STT + TTS, zero mock audio).
 */

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: { transcript: string; confidence: number };
    };
  };
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

export interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
}

export function selectPreferredEnglishVoice(): SpeechSynthesisVoice | null {
  if (!isSpeechSynthesisSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const preferredKeywords = [
    "Microsoft Neerja Online",
    "Microsoft Prabhat Online",
    "Heera",
    "Ravi",
    "Rishi",
    "Google US English",
    "Google UK English Female",
    "Microsoft Aria Online",
    "Microsoft Guy Online",
    "Samantha",
    "Daniel",
    "Karen",
    "Serena",
  ];

  const indianEnglishVoice = voices.find((v) => v.lang.toLowerCase() === "en-in");
  if (indianEnglishVoice) return indianEnglishVoice;

  for (const keyword of preferredKeywords) {
    const match = voices.find((v) => v.name.includes(keyword) && v.lang.toLowerCase().startsWith("en"));
    if (match) return match;
  }

  return (
    voices.find((v) => v.lang.toLowerCase() === "en-us") ||
    voices.find((v) => v.lang.toLowerCase().startsWith("en")) ||
    voices[0]
  );
}

export function describeSpeechError(errorCode: string): string {
  switch (errorCode) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone permission was denied. Enable mic access in your browser settings or continue using text chat below.";
    case "audio-capture":
      return "No microphone was detected on this device. You can continue typing your request below.";
    case "no-speech":
      return "No speech was heard. Press Speak to try again or type your message below.";
    case "network":
      return "Speech recognition service could not be reached. Please try again or use text chat.";
    case "aborted":
      return "";
    default:
      return `Speech recognition stopped (${errorCode}). You can retry or use text chat.`;
  }
}
