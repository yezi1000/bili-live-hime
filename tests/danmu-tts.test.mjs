// node --experimental-test-module-mocks --test tests/danmu-tts.test.mjs
import assert from "node:assert/strict";
import { mock, test, afterEach } from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import { DEFAULT_CONFIG } from "../src/types/config.ts";

const requests = [];
const audio = [];
const errors = [];
const notices = [];
globalThis.window = globalThis;
globalThis.Audio = class {
  play() {
    audio.push(this);
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
};
mock.module("@tauri-apps/api/core", {
  namedExports: {
    invoke(command, args) {
      const request = Promise.withResolvers();
      requests.push({ command, ...args, ...request });
      return request.promise;
    },
  },
});
mock.module("sonner", {
  namedExports: {
    toast: {
      error: (message) => errors.push(message),
      info: (message) => notices.push(message),
    },
  },
});
const {
  configureDanmuSpeech,
  enqueueDanmu,
  enqueueSuperChat,
  testDanmuSpeech,
  stopDanmuSpeech,
} = await import("../src/utils/danmu-tts.ts");
const both = {
  ...DEFAULT_CONFIG,
  edgeTtsEnabled: true,
  superChatTtsEnabled: true,
};
async function finish(index) {
  // The blob size identifies which synthesized clip was actually played.
  requests[index].resolve(new ArrayBuffer(index + 1));
  await tick();
}
afterEach(() => {
  configureDanmuSpeech();
  requests.length = audio.length = errors.length = notices.length = 0;
});

test("independent switches, amount, voices and stale requests", async () => {
  configureDanmuSpeech(DEFAULT_CONFIG);
  enqueueDanmu("小明", "关闭");
  enqueueSuperChat("小明", "关闭", 100);
  assert.equal(requests.length, 0);
  configureDanmuSpeech({ ...both, edgeTtsEnabled: false });
  enqueueDanmu("小明", "不播放");
  enqueueSuperChat("小明", "辛苦了", 100);
  assert.equal(requests[0].text, "感谢小明送来的100元醒目留言，辛苦了");
  assert.equal(requests[0].voice, both.superChatTtsVoice);
  await finish(0);
  configureDanmuSpeech(both);
  enqueueDanmu("小明", "你好");
  assert.equal(requests[1].voice, both.edgeTtsVoice);
  configureDanmuSpeech({
    ...both,
    edgeTtsEnabled: false,
    superChatReadAmount: false,
  });
  assert.ok(!audio[0].paused);
  await finish(1);
  enqueueSuperChat("小明", "再见", 100);
  assert.equal(requests[2].text, "感谢小明送来的醒目留言，再见");
  configureDanmuSpeech({ ...both, superChatTtsEnabled: false });
  assert.ok(audio[0].paused);
  await finish(2);
  assert.equal(audio.length, 1);
  enqueueDanmu("", "你好 https://example.com");
  assert.equal(requests[3].text, "观众说，你好");
});

test("SC beats a prefetched chat, stays FIFO through floods and chat expiry", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 100 });
  configureDanmuSpeech(both);
  enqueueDanmu("A", "一");
  await finish(0);
  enqueueDanmu("B", "二");
  await finish(1);
  enqueueSuperChat("C", "第一条", 30);
  enqueueSuperChat("D", "第二条", 50);
  for (let i = 0; i < 30; i++) enqueueDanmu("E", String(i));
  await finish(2);
  assert.equal(audio.length, 1);
  audio[0].onended();
  assert.equal((await (await fetch(audio[1].src)).blob()).size, 3);
  assert.match(requests[3].text, /第二条/);
  t.mock.timers.tick(20000);
  await finish(3);
  audio[1].onended();
  assert.equal((await (await fetch(audio[2].src)).blob()).size, 4);
  audio[2].onended();
  assert.equal(audio.length, 3);
  assert.equal(requests.length, 4);
});

test("Fish never prefetches, and muting SC preserves chat", async () => {
  const fish = {
    ...both,
    ttsBackend: "fish",
    fishVoiceId: "chat",
    superChatFishVoiceId: "sc",
  };
  configureDanmuSpeech(fish);
  enqueueDanmu("小明", "hello");
  await finish(0);
  enqueueDanmu("小明", "again");
  enqueueSuperChat("小红", "谢谢", 50);
  assert.equal(requests.length, 1);
  audio[0].onended();
  assert.equal(requests[1].command, "synthesize_fish_tts");
  assert.equal(requests[1].referenceId, "sc");
  assert.equal(requests[1].model, "s3-pro-free");
  configureDanmuSpeech({ ...fish, superChatTtsEnabled: false });
  assert.equal(requests[2].referenceId, "chat");
  await finish(1);
  await finish(2);
  assert.equal(audio.length, 2);
  assert.equal((await (await fetch(audio[1].src)).blob()).size, 3);
});

test("Fish failure never retries the failed request or loses the next SC", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  configureDanmuSpeech({ ...both, ttsBackend: "fish" });
  enqueueSuperChat("A", "失败", 30);
  enqueueSuperChat("B", "保留", 100);
  requests[0].reject("限流");
  await tick();
  enqueueDanmu("C", "暂停");
  assert.deepEqual(errors, ["限流"]);
  assert.equal(requests.length, 1);
  t.mock.timers.tick(30000);
  assert.equal(requests.length, 2);
  assert.match(requests[1].text, /保留/);
  stopDanmuSpeech();
  await finish(1);
  assert.equal(audio.length, 0);
});

test("preview is available for either channel with automatic speech off", async () => {
  configureDanmuSpeech(DEFAULT_CONFIG);
  testDanmuSpeech("chat");
  assert.equal(requests[0].text, "小明说，今天玩什么游戏？");
  testDanmuSpeech("superchat");
  assert.equal(
    requests[1].text,
    "感谢小明送来的100元醒目留言，主播今天辛苦了。",
  );
  await finish(0);
  await finish(1);
  assert.equal(audio.length, 1);
});

const paidFish = { ...both, ttsBackend: "fish", fishTtsModel: "s3-pro" };

test("queued Fish Super Chats use the amount setting at request time", async () => {
  configureDanmuSpeech(paidFish);
  enqueueDanmu("小明", "开始");
  await finish(0);
  enqueueSuperChat("A", "第一条", 100);
  enqueueSuperChat("B", "第二条", 50);
  configureDanmuSpeech({ ...paidFish, superChatReadAmount: false });
  assert.equal(requests.length, 1);
  audio[0].onended();
  assert.equal(requests[1].text, "感谢A送来的醒目留言，第一条");
  await finish(1);
  configureDanmuSpeech(paidFish);
  audio[1].onended();
  assert.equal(requests[2].text, "感谢B送来的50元醒目留言，第二条");
});

for (const prepared of [true, false]) {
  test(`Edge rebuilds ${prepared ? "cached" : "in-flight"} SC audio after muting amounts`, async () => {
    configureDanmuSpeech(both);
    enqueueDanmu("A", "播放中");
    await finish(0);
    enqueueSuperChat("B", "留言", 100);
    assert.match(requests[1].text, /100元/);
    if (prepared) await finish(1);
    configureDanmuSpeech({ ...both, superChatReadAmount: false });
    if (!prepared) await finish(1);
    assert.equal(requests.length, 3);
    assert.equal(requests[2].text, "感谢B送来的醒目留言，留言");
    assert.ok(!audio[0].paused);
    audio[0].onended();
    assert.equal(audio.length, 1);
    await finish(2);
    assert.equal((await (await fetch(audio[1].src)).blob()).size, 3);
  });
}

test("a queued preview starts as soon as Fish auto narration fails", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  configureDanmuSpeech(paidFish);
  enqueueDanmu("A", "合成中");
  enqueueSuperChat("B", "冷却后播报", 100);
  testDanmuSpeech("chat");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].text, "A说，合成中");

  requests[0].reject("限流");
  await tick();
  assert.equal(requests.length, 2);
  assert.equal(requests[1].text, "小明说，今天玩什么游戏？");
  testDanmuSpeech("chat");
  assert.equal(requests.length, 2);
  await finish(1);
  audio[0].onended();

  t.mock.timers.tick(29999);
  assert.equal(requests.length, 2);
  t.mock.timers.tick(1);
  assert.equal(requests.length, 3);
  assert.match(requests[2].text, /冷却后播报/);
});

for (const fails of [false, true]) {
  test(`a ${fails ? "failed" : "successful"} preview preserves the original Fish cooldown`, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    configureDanmuSpeech(paidFish);
    enqueueSuperChat("A", "失败", 30);
    enqueueSuperChat("B", "等候", 100);
    requests[0].reject("限流");
    await tick();
    t.mock.timers.tick(5000);
    testDanmuSpeech("chat");
    assert.equal(requests.length, 2);
    assert.match(requests[1].text, /小明说/);
    if (fails) {
      requests[1].reject("试听失败");
      await tick();
    } else {
      await finish(1);
      audio[0].onended();
    }
    t.mock.timers.tick(24999);
    assert.equal(requests.length, 2);
    t.mock.timers.tick(1);
    assert.equal(requests.length, 3);
    assert.match(requests[2].text, /等候/);
  });
}

test("repeated paid previews share one pending request and allow replay after completion", async () => {
  configureDanmuSpeech(paidFish);
  testDanmuSpeech("superchat");
  testDanmuSpeech("superchat");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].model, "s3-pro");
  await finish(0);
  assert.equal(audio.length, 1);
  audio[0].onended();
  testDanmuSpeech("superchat");
  assert.equal(requests.length, 2);
});

test("muting an in-flight Fish price skips the stale clip without billing a retry", async () => {
  configureDanmuSpeech(paidFish);
  enqueueSuperChat("A", "合成中", 100);
  enqueueSuperChat("B", "等待中", 30);
  configureDanmuSpeech({ ...paidFish, superChatReadAmount: false });
  assert.equal(requests.length, 1);
  await finish(0);
  assert.equal(audio.length, 0);
  assert.equal(notices.length, 1);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].text, "感谢B送来的醒目留言，等待中");
  await finish(1);
  assert.equal(audio.length, 1);
});

test("a rejected paid preview can be requested again explicitly", async () => {
  configureDanmuSpeech(paidFish);
  testDanmuSpeech("chat");
  testDanmuSpeech("chat");
  assert.equal(requests.length, 1);
  requests[0].reject("试听失败");
  await tick();
  testDanmuSpeech("chat");
  assert.equal(requests.length, 2);
  await finish(1);
  assert.equal(audio.length, 1);
});
