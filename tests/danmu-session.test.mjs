import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, mock, test } from "node:test";
import { encWbi } from "../src/lib/wbi.ts";

registerHooks({
  resolve(id, context, next) {
    return next(
      id.startsWith("@/")
        ? new URL(`../src/${id.slice(2)}.ts`, import.meta.url).href
        : id,
      context,
    );
  },
});

const requests = [];
const replies = [];
const commands = [];
const events = new Map();
const errors = [];
// This test exercises the connection lifecycle, not protobuf decoding.
mock.module("../src/protos/InteractWordV2.ts", {
  namedExports: { InteractWordV2: {} },
});
let saved;
globalThis.window = { clearTimeout };
mock.module("@tauri-apps/plugin-http", {
  namedExports: {
    async fetch(url, options) {
      requests.push({ url: new URL(url), ...options });
      assert.ok(replies.length, "unexpected HTTP request");
      return Response.json(await replies.shift());
    },
  },
});
mock.module("@tauri-apps/api/core", {
  namedExports: {
    async invoke(name, args) {
      if (name === "comment_is_connected") return false;
      commands.push({ name, args });
    },
  },
});
mock.module("@tauri-apps/api/event", {
  namedExports: {
    async listen(name, callback) {
      events.set(name, callback);
      return () => events.delete(name);
    },
  },
});
mock.module("@tauri-apps/plugin-fs", {
  namedExports: {
    BaseDirectory: { AppConfig: 1 },
    exists: async () => true,
    mkdir: async () => {},
    readTextFile: async () => saved,
    writeTextFile: async (_, value) => {
      saved = value;
    },
  },
});
mock.module("sonner", {
  namedExports: {
    toast: {
      error(message) {
        errors.push(message);
      },
    },
  },
});

const { useConfigStore: config } = await import("../src/store/config.ts");
const { useWsStore: ws } = await import("../src/store/ws.ts");
const { initializeAccount } =
  await import("../src/utils/initialize-account.ts");
const cookies = [
  { name: "SESSDATA", value: "session" },
  { name: "bili_jct", value: "csrf" },
];
const ok = (data) => ({ code: 0, data });
const blocked = { code: -352, message: "-352" };
const imgKey = "a".repeat(32);
const subKey = "b".repeat(32);
const account = ok({
  mid: 23,
  uname: "test",
  face: "",
  wbi_img: {
    img_url: `https://example.org/${imgKey}.png`,
    sub_url: `https://example.org/${subKey}.png`,
  },
});

beforeEach(async () => {
  requests.length = replies.length = commands.length = errors.length = 0;
  saved = JSON.stringify({
    cookies,
    uid: 23,
    roomId: 45,
    img_url: imgKey,
    sub_url: subKey,
    roomToken: "expired",
  });
  await config.getState().init();
  ws.setState(ws.getInitialState());
  await ws.getState().initListeners();
});

test("login completes before any chat request and a rejected ticket preserves the session", async () => {
  replies.push(account, ok({ room_id: 123 }), ok([]), blocked);
  assert.equal(await initializeAccount(() => {}), true);
  assert.equal(requests.length, 3);
  assert.equal(config.getState().config.roomId, 123);
  await ws.getState().connect();
  assert.equal(requests.length, 4);
  assert.equal(commands.length, 0);
  assert.equal(ws.getState().connecting, false);
  assert.match(errors[0], /-352/);
  await config.getState().flush();
  assert.deepEqual(JSON.parse(saved).cookies, cookies);
  assert.equal("roomToken" in JSON.parse(saved), false);
});

test("a chat failure keeps stream settings for the current room, never for a different one", async () => {
  const streams = [{ type: "rtmp", address: "example", key: "sample" }];
  config.getState().updateConfig({ streams, isOpenLive: true });
  replies.push(account, ok({ room_id: 45 }), ok([]), blocked);
  await initializeAccount(() => {});
  await ws.getState().connect();
  assert.deepEqual(config.getState().config.streams, streams);
  assert.equal(config.getState().config.isOpenLive, true);
  replies.push(account, ok({ room_id: 46 }), ok([]));
  await initializeAccount(() => {});
  assert.deepEqual(config.getState().config.streams, []);
  assert.equal(config.getState().config.isOpenLive, false);
  await config.getState().flush();
});

test("only an explicit unauthenticated account response clears login", async () => {
  replies.push(blocked, account, { code: -101 }, { code: -101 });
  await assert.rejects(
    initializeAccount(() => {}),
    /-352/,
  );
  assert.deepEqual(config.getState().config.cookies, cookies);
  await assert.rejects(
    initializeAccount(() => {}),
    /-101/,
  );
  assert.deepEqual(config.getState().config.cookies, cookies);
  assert.equal(await initializeAccount(() => {}), false);
  assert.deepEqual(config.getState().config.cookies, []);
});

test("account and chat requests use the current WebView UA without stale client hints", async (t) => {
  let userAgent = "TestWebView/1.0";
  t.mock.getter(globalThis, "navigator", () => ({ userAgent }));
  replies.push(
    account,
    ok({ room_id: 45 }),
    ok([]),
    blocked,
    ok({ token: "new" }),
  );
  assert.equal(await initializeAccount(() => {}), true);
  await ws.getState().connect();
  assert.equal(requests.length, 4);
  for (const { headers } of requests) {
    assert.equal(headers["user-agent"], userAgent);
    assert.ok(!Object.keys(headers).some((key) => key.startsWith("sec-ch-ua")));
  }
  userAgent = "TestWebView/2.0";
  await ws.getState().connect();
  assert.equal(requests.length, 5);
  assert.equal(requests[4].headers["user-agent"], userAgent);
  assert.equal(commands[0].args.token, "new");
  await config.getState().flush();
});

test("one signed ticket per attempt, server acknowledgement required, retry signs again", async (t) => {
  let now = 1800000000000;
  t.mock.method(Date, "now", () => now);
  const endpoint =
    "https://api.live.bilibili.com/xlive/web-room/v1/index/getDanmuInfo";
  replies.push(ok({ token: "first" }), ok({ token: "second" }));
  await Promise.all([ws.getState().connect(), ws.getState().connect()]);
  assert.equal(requests.length, 1);
  assert.equal(
    requests[0].url.href,
    `${endpoint}?${encWbi({ id: 45, type: 0 }, imgKey, subKey)}`,
  );
  assert.equal(requests[0].headers.origin, "https://live.bilibili.com");
  assert.equal(requests[0].headers.referer, "https://live.bilibili.com/");
  assert.equal(requests[0].headers.cookie, "SESSDATA=session; bili_jct=csrf");
  assert.equal(commands[0].name, "comment_connect");
  assert.equal(commands[0].args.uid, 23);
  assert.equal(commands[0].args.room, 45);
  assert.equal(commands[0].args.token, "first");
  assert.equal(ws.getState().connected, false);
  assert.equal(ws.getState().connecting, true);
  events.get("connection-error")({ payload: { error: "弹幕鉴权失败" } });
  events.get("connection-closed")({ payload: {} });
  assert.equal(ws.getState().connecting, false);
  assert.equal(requests.length, 1);
  now += 2000;
  await ws.getState().connect();
  assert.equal(
    requests[1].url.href,
    `${endpoint}?${encWbi({ id: 45, type: 0 }, imgKey, subKey)}`,
  );
  assert.notEqual(requests[1].url.href, requests[0].url.href);
  assert.equal(commands[1].args.token, "second");
  events.get("connection-success")({ payload: {} });
  assert.equal(ws.getState().connected, true);
  assert.equal(ws.getState().connecting, false);
  await ws.getState().connect();
  assert.equal(requests.length, 2);
});

test("missing or blank tokens never reach the socket", async () => {
  for (const value of [undefined, " ", 123]) {
    replies.push(ok({ token: value }));
    await ws.getState().connect();
    assert.equal(ws.getState().connecting, false);
  }
  assert.equal(commands.length, 0);
  assert.equal(requests.length, 3);
  assert.deepEqual(config.getState().config.cookies, cookies);
});

test("logout aborts a pending request and ignores a late success", async () => {
  const ticket = Promise.withResolvers();
  replies.push(ticket.promise);
  const attempt = ws.getState().connect();
  await ws.getState().disconnect();
  config.getState().clearAuth();
  assert.ok(requests[0].signal.aborted);
  ticket.resolve(ok({ token: "late" }));
  await attempt;
  assert.deepEqual(
    commands.map(({ name }) => name),
    ["comment_disconnect"],
  );
  assert.equal(ws.getState().connecting, false);
  assert.equal(errors.length, 0);
});
