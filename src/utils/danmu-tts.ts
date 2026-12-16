import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import type { AppConfig } from "@/types/config";

export type SpeechKind = "chat" | "superchat";

interface Job {
  kind: SpeechKind;
  name: string;
  body: string;
  amount?: number;
  expires: number;
  preview?: boolean;
  clip?: { text: string; bytes: ArrayBuffer };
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
  if (!config || preparing || (cooldown !== undefined && !preview)) return;
  while (chats.length && chats[0].expires <= Date.now()) chats.shift();
  const job = preview ?? superChats[0] ?? chats[0];
  if (!job) return;
  const fish = config.ttsBackend === "fish";
  const text = speechText(job, config.superChatReadAmount);
  // Check again after synthesis and before playback, including Edge prefetch.
  if (job.clip && job.clip.text !== text) {
    if (!fish) {
      job.clip = undefined;
    } else if (!config.superChatReadAmount) {
      // Never resubmit a potentially billable clip or play a muted price.
      removeJob(job);
      toast.info("已关闭金额朗读，跳过已合成的含金额语音");
      pump();
      return;
    }
  }
  if (job.clip) {
    if (playing) return;
    removeJob(job);
    play(job, job.clip.bytes);
    pump();
    return;
  }
  if (playing && fish) return;
  preparing = job;
  const sc = job.kind === "superchat";
  const request = fish
    ? invoke<ArrayBuffer>("synthesize_fish_tts", {
        text,
        model: config.fishTtsModel,
        referenceId: sc ? config.superChatFishVoiceId : config.fishVoiceId,
      })
    : invoke<ArrayBuffer>("synthesize_edge_tts", {
        text,
        voice: sc ? config.superChatTtsVoice : config.edgeTtsVoice,
      });
  void request
    .then((bytes) => {
      if (preparing !== job) return;
      preparing = undefined;
      job.clip = { text, bytes };
      pump();
    })
    .catch((error) => {
      if (preparing !== job) return;
      preparing = undefined;
      removeJob(job);
      toast.error(String(error), { id: "danmu-tts-error" });
      if (fish && !job.preview) {
        // Do not retry a potentially billable request. Keep other paid messages.
        chats.length = 0;
        cooldown = window.setTimeout(() => {
          cooldown = undefined;
          pump();
        }, 30000);
      }
      // A preview queued during synthesis can run even while automatic speech waits.
      pump();
    });
}

function cleanForSpeech(value: string, limit: number) {
  const clean = value
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(clean).slice(0, limit).join("");
}

function speechText({ kind, name, body, amount }: Job, readAmount: boolean) {
  if (kind === "chat") return `${name}说，${body}`;
  const price =
    readAmount &&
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
  const body = cleanForSpeech(message, 60);
  if (!body) return;
  // Preserve the in-flight/prepared head and at most three waiting messages.
  const firstWaiting =
    (preparing && preparing === chats[0]) || chats[0]?.clip ? 1 : 0;
  if (chats.length - firstWaiting >= 3) chats.splice(firstWaiting, 1);
  chats.push({
    kind: "chat",
    name: cleanForSpeech(username, 20) || "观众",
    body,
    expires: Date.now() + 15000,
  });
  pump();
}

export function enqueueSuperChat(
  username: string,
  message: string,
  amount: number,
) {
  if (!config?.superChatTtsEnabled) return;
  const body = cleanForSpeech(message, 60);
  if (!body) return;
  superChats.push({
    kind: "superchat",
    name: cleanForSpeech(username, 20) || "观众",
    body,
    amount,
    expires: Infinity,
  });
  pump();
}

export function testDanmuSpeech(kind: SpeechKind) {
  if (!config || preview?.kind === kind) return;
  if (playing?.job.preview) releaseAudio();
  if (preparing?.preview) preparing = undefined;
  preview = {
    kind,
    preview: true,
    expires: Infinity,
    name: "小明",
    body: kind === "chat" ? "今天玩什么游戏？" : "主播今天辛苦了。",
    amount: kind === "superchat" ? 100 : undefined,
  };
  pump();
}
