import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import type { AppConfig } from "@/types/config";

export type SpeechKind = "chat" | "superchat";

interface Job {
  kind: SpeechKind;
  text: string;
  expires: number;
  preview?: boolean;
  bytes?: ArrayBuffer;
}

let config: AppConfig | undefined;
const chats: Job[] = [];
const superChats: Job[] = [];
let preview: Job | undefined;
let preparing: Job | undefined;
let playing: { job: Job; audio: HTMLAudioElement; timer: number } | undefined;
let cooldown: number | undefined;

function releaseAudio() {
  if (!playing) return;
  const { audio, timer } = playing;
  playing = undefined;
  window.clearTimeout(timer);
  audio.onended = audio.onerror = null;
  audio.pause();
  URL.revokeObjectURL(audio.src);
}

function cancel(kind: SpeechKind) {
  (kind === "chat" ? chats : superChats).length = 0;
  if (preview?.kind === kind) preview = undefined;
  if (preparing?.kind === kind) preparing = undefined;
  if (playing?.job.kind === kind) releaseAudio();
}

export function stopDanmuSpeech() {
  cancel("chat");
  cancel("superchat");
  window.clearTimeout(cooldown);
  cooldown = undefined;
}

export function configureDanmuSpeech(value?: AppConfig) {
  const old = config;
  config = value;
  if (
    !old ||
    !value ||
    old.ttsBackend !== value.ttsBackend ||
    old.fishTtsModel !== value.fishTtsModel ||
    old.uid !== value.uid ||
    old.roomId !== value.roomId
  ) {
    stopDanmuSpeech();
    return;
  }
  // Muting one channel must leave the other channel's queue and audio intact.
  if (
    (old.edgeTtsEnabled && !value.edgeTtsEnabled) ||
    old.edgeTtsVoice !== value.edgeTtsVoice ||
    old.fishVoiceId !== value.fishVoiceId
  ) {
    cancel("chat");
  }
  if (
    (old.superChatTtsEnabled && !value.superChatTtsEnabled) ||
    old.superChatTtsVoice !== value.superChatTtsVoice ||
    old.superChatFishVoiceId !== value.superChatFishVoiceId
  ) {
    cancel("superchat");
  }
  pump();
}

function play(job: Job, bytes: ArrayBuffer) {
  const audio = new Audio();
  const finish = (failed: boolean) => {
    if (playing?.audio !== audio) return;
    releaseAudio();
    if (failed)
      toast.error("MP3 播放失败，请在设置中点击试听", {
        id: "danmu-tts-error",
      });
    pump();
  };
  audio.onended = () => finish(false);
  audio.onerror = () => finish(true);
  playing = { job, audio, timer: window.setTimeout(() => finish(true), 45000) };
  audio.src = URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" }));
  void audio.play().catch(() => finish(true));
}

function removeJob(job: Job) {
  if (preview === job) preview = undefined;
  else if (job.kind === "superchat") superChats.shift();
  else chats.shift();
}

// Keep a prepared Edge clip in its own queue. A newly arrived Super Chat
// can go first, even if the next ordinary clip has already been synthesized.
function pump() {
  if (!config || preparing || cooldown !== undefined) return;
  while (chats.length && chats[0].expires <= Date.now()) chats.shift();
  const job = preview ?? superChats[0] ?? chats[0];
  if (!job) return;
  if (job.bytes) {
    if (playing) return;
    removeJob(job);
    play(job, job.bytes);
    pump();
    return;
  }
  if (playing && config.ttsBackend === "fish") return;
  preparing = job;
  const sc = job.kind === "superchat";
  const fish = config.ttsBackend === "fish";
  const request = fish
    ? invoke<ArrayBuffer>("synthesize_fish_tts", {
        text: job.text,
        model: config.fishTtsModel,
        referenceId: sc ? config.superChatFishVoiceId : config.fishVoiceId,
      })
    : invoke<ArrayBuffer>("synthesize_edge_tts", {
        text: job.text,
        voice: sc ? config.superChatTtsVoice : config.edgeTtsVoice,
      });
  void request
    .then((bytes) => {
      if (preparing !== job) return;
      preparing = undefined;
      job.bytes = bytes;
      pump();
    })
    .catch((error) => {
      if (preparing !== job) return;
      preparing = undefined;
      removeJob(job);
      toast.error(String(error), { id: "danmu-tts-error" });
      if (fish) {
        // Do not retry a potentially billable request. Keep other paid messages.
        chats.length = 0;
        cooldown = window.setTimeout(() => {
          cooldown = undefined;
          pump();
        }, 30000);
      } else {
        pump();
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

function speechText(
  kind: SpeechKind,
  username: string,
  message: string,
  amount?: number,
) {
  const body = cleanForSpeech(message, 60);
  if (!body) return "";
  const name = cleanForSpeech(username, 20) || "观众";
  if (kind === "chat") return `${name}说，${body}`;
  const price =
    config?.superChatReadAmount &&
    amount &&
    Number.isFinite(amount) &&
    amount >= 0.01 &&
    amount <= 999999999
      ? `${Number(amount.toFixed(2))}元`
      : "";
  return `感谢${name}送来的${price}醒目留言，${body}`;
}

export function enqueueDanmu(username: string, message: string) {
  if (!config?.edgeTtsEnabled || cooldown !== undefined) return;
  const text = speechText("chat", username, message);
  if (!text) return;
  // Preserve the in-flight/prepared head and at most three waiting messages.
  const firstWaiting =
    (preparing && preparing === chats[0]) || chats[0]?.bytes ? 1 : 0;
  if (chats.length - firstWaiting >= 3) chats.splice(firstWaiting, 1);
  chats.push({ kind: "chat", text, expires: Date.now() + 15000 });
  pump();
}

export function enqueueSuperChat(
  username: string,
  message: string,
  amount: number,
) {
  if (!config?.superChatTtsEnabled) return;
  const text = speechText("superchat", username, message, amount);
  if (!text) return;
  superChats.push({ kind: "superchat", text, expires: Infinity });
  pump();
}

export function testDanmuSpeech(kind: SpeechKind) {
  if (!config) return;
  if (playing?.job.preview) releaseAudio();
  if (preparing?.preview) preparing = undefined;
  window.clearTimeout(cooldown);
  cooldown = undefined;
  preview = {
    kind,
    preview: true,
    expires: Infinity,
    text:
      kind === "chat"
        ? speechText(kind, "小明", "今天玩什么游戏？")
        : speechText(kind, "小明", "主播今天辛苦了。", 100),
  };
  pump();
}
