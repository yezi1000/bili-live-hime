import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";

interface Job {
  text: string;
  expires: number;
  bytes?: ArrayBuffer;
}

const queue: Job[] = [];
let voice = "";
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

export function enableDanmuSpeech(selectedVoice: string) {
  voice = selectedVoice;
  return () => {
    voice = "";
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
  if (!voice) return;
  if (next?.bytes && !current) {
    const { bytes, expires } = next;
    next = undefined;
    if (expires > Date.now()) play(bytes);
  }
  if (next) return;
  while (queue.length && queue[0].expires <= Date.now()) queue.shift();
  const job = queue.shift();
  if (!job) return;
  next = job;
  void invoke<ArrayBuffer>("synthesize_edge_tts", { text: job.text, voice })
    .then((bytes) => {
      if (next !== job) return;
      job.bytes = bytes;
      pump();
    })
    .catch((error) => {
      if (next === job) {
        next = undefined;
        queue.length = 0;
        toast.error(String(error), { id: "danmu-tts-error" });
      }
    });
}

export function enqueueDanmu(raw: unknown) {
  if (!voice || typeof raw !== "string") return;
  const text = raw.replace(/https?:\/\/\S+/gi, "").replace(/\s+/g, " ").trim();
  if (!text) return;
  if (queue.length >= 3) queue.shift();
  queue.push({
    text: Array.from(text).slice(0, 60).join(""),
    expires: Date.now() + 15000,
  });
  pump();
}

export function testDanmuSpeech() {
  stopDanmuSpeech();
  enqueueDanmu("你好，这是一条弹幕播报测试。");
}
