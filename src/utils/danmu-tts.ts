import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import type { AppConfig } from "@/types/config";

interface SpeechOptions {
  backend: AppConfig["ttsBackend"];
  voice: string;
  model: AppConfig["fishTtsModel"];
  referenceId: string;
}

interface Job {
  options: SpeechOptions;
  text: string;
  expires: number;
  bytes?: ArrayBuffer;
}

const queue: Job[] = [];
let active: SpeechOptions | undefined;
let retryAfter = 0;
let next: Job | undefined;
let current: HTMLAudioElement | undefined;
let timer: number | undefined;

function releaseAudio() {
  window.clearTimeout(timer);
  const audio = current;
  current = undefined;
  if (!audio) return;
  audio.onended = audio.onerror = null;
  audio.pause();
  URL.revokeObjectURL(audio.src);
}

export function stopDanmuSpeech() {
  queue.length = 0;
  next = undefined; // Ignore any in-flight result from the old queue.
  releaseAudio();
}

export function configureDanmuSpeech(enabled: boolean, options: SpeechOptions) {
  stopDanmuSpeech();
  active = enabled ? options : undefined;
  retryAfter = 0;
  return () => {
    active = undefined;
    stopDanmuSpeech();
  };
}

function fail(reason: unknown) {
  stopDanmuSpeech();
  toast.error(String(reason), { id: "danmu-tts-error" });
}

function play(bytes: ArrayBuffer) {
  const audio = new Audio();
  current = audio;
  const failed = () => {
    if (current === audio) fail("MP3 播放失败，请在设置中点击试听");
  };
  audio.onended = () => {
    if (current !== audio) return;
    releaseAudio();
    pump();
  };
  audio.onerror = failed;
  timer = window.setTimeout(failed, 30000);
  audio.src = URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" }));
  void audio.play().catch(failed);
}

// One playing clip, at most one synthesis or prepared clip ahead.
function pump() {
  if (next?.bytes && !current) {
    const { bytes, expires } = next;
    next = undefined;
    if (expires > Date.now()) play(bytes);
  }
  if (next) return;
  // Avoid spending Fish Audio credits on clips that might never be played.
  if (current && queue[0]?.options.backend === "fish") return;
  while (queue.length && queue[0].expires <= Date.now()) queue.shift();
  const job = queue.shift();
  if (!job) return;
  next = job;
  const { backend, voice, model, referenceId } = job.options;
  const request =
    backend === "fish"
      ? invoke<ArrayBuffer>("synthesize_fish_tts", {
          text: job.text,
          model,
          referenceId,
        })
      : invoke<ArrayBuffer>("synthesize_edge_tts", { text: job.text, voice });
  void request
    .then((bytes) => {
      if (next !== job) return;
      job.bytes = bytes;
      pump();
    })
    .catch((error) => {
      if (next === job) {
        if (backend === "fish") retryAfter = Date.now() + 30000;
        next = undefined;
        queue.length = 0;
        toast.error(String(error), { id: "danmu-tts-error" });
      }
    });
}

function cleanForSpeech(value: string, limit: number) {
  const clean = value
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(clean).slice(0, limit).join("");
}

export function enqueueDanmu(username: string, message: string) {
  if (!active || Date.now() < retryAfter) return;
  enqueue(active, username, message);
}

function enqueue(options: SpeechOptions, username: string, message: string) {
  const body = cleanForSpeech(message, 60);
  if (!body) return;
  const name = cleanForSpeech(username, 20) || "观众";
  if (queue.length >= 3) queue.shift();
  queue.push({
    options,
    text: `${name}说，${body}`,
    expires: Date.now() + 15000,
  });
  pump();
}

export function testDanmuSpeech(options: SpeechOptions) {
  stopDanmuSpeech();
  retryAfter = 0;
  enqueue(options, "小明", "今天玩什么游戏？");
}
