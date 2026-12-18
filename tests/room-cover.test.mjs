import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, mock, test } from "node:test";
import { cropRect, loadCover } from "../src/utils/cover-image.ts";

// Use the actual store, signature helper and HTTP serializer with fake responses.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) {
      return next(
        new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href,
        context,
      );
    }
    return next(specifier, context);
  },
});
const requests = [];
const replies = [];
mock.module("@tauri-apps/plugin-http", {
  namedExports: {
    async fetch(url, options) {
      requests.push({ url: new URL(url), ...options });
      assert.ok(replies.length, "unexpected HTTP request");
      return Response.json(replies.shift());
    },
  },
});
const { useConfigStore } = await import("../src/store/config.ts");
const { getRoomCover, submitRoomCover } =
  await import("../src/api/room-cover.ts");
const image = new Blob(["jpeg"], { type: "image/jpeg" });
const location = "https://i0.hdslb.com/bfs/live/new_room_cover/picture.jpg";
const uploaded = { code: 0, data: { location } };
beforeEach(() => {
  requests.length = replies.length = 0;
  useConfigStore.setState({
    config: {
      ...useConfigStore.getInitialState().config,
      uid: 123,
      roomId: 456,
      cookies: [
        { name: "bili_jct", value: "a+b" },
        { name: "SESSDATA", value: "mock" },
      ],
    },
  });
});

test("cover upload uses multipart and updates only the horizontal cover", async () => {
  replies.push(uploaded, {
    code: 0,
    data: { audit_info: { audit_title_status: 1 } },
  });
  assert.deepEqual(await submitRoomCover(image), { url: location });
  const [upload, update] = requests;
  assert.equal(
    upload.url.origin + upload.url.pathname,
    "https://api.bilibili.com/x/upload/web/image",
  );
  assert.equal(upload.url.searchParams.get("csrf"), "a+b");
  assert.equal(upload.headers.cookie, "bili_jct=a+b; SESSDATA=mock");
  assert.equal(upload.body.get("bucket"), "live");
  assert.equal(upload.body.get("dir"), "new_room_cover");
  assert.equal(upload.body.get("file").type, "image/jpeg");
  assert.equal(await upload.body.get("file").text(), "jpeg");
  assert.equal(
    update.url.href,
    "https://api.live.bilibili.com/xlive/app-blink/v1/preLive/UpdatePreLiveInfo",
  );
  assert.deepEqual(Object.fromEntries(new URLSearchParams(update.body)), {
    platform: "pc_link",
    mobi_app: "pc_link",
    build: "1",
    cover: location,
    csrf: "a+b",
    csrf_token: "a+b",
  });
});

test("no room update after an invalid upload or server rejection", async () => {
  replies.push(
    { code: 0, data: { location: "https://i0.hdslb.com.example.com/a.jpg" } },
    { code: -1, message: "图片不合规" },
  );
  await assert.rejects(submitRoomCover(image), /地址无效/);
  await assert.rejects(submitRoomCover(image), /图片不合规/);
  assert.equal(requests.length, 2);
});

test("account changes abort the second request and missing cookies block uploads", async () => {
  replies.push(uploaded);
  const submission = submitRoomCover(image);
  useConfigStore.setState({ config: useConfigStore.getInitialState().config });
  await assert.rejects(submission, /登录信息已变更/);
  await assert.rejects(submitRoomCover(image), /重新登录/);
  assert.equal(requests.length, 1);
});

test("an upload alone cannot report success", async () => {
  replies.push(uploaded, { code: 100402, message: "图片地址不合法" });
  await assert.rejects(submitRoomCover(image), /图片地址不合法/);
});

test("PreLive reads the cover audit reason, normalizes HTTP and handles empty rooms", async () => {
  const cover = { url: location, auditStatus: -1, auditReason: "图片模糊" };
  replies.push(
    {
      code: 0,
      data: { cover: { ...cover, url: location.replace("https:", "http:") } },
    },
    { code: 0, data: { cover: null } },
  );
  const { signal } = new AbortController();
  assert.deepEqual(await getRoomCover(signal), cover);
  assert.equal(requests[0].url.searchParams.get("cover"), "true");
  assert.ok(requests[0].url.searchParams.get("sign"));
  assert.deepEqual(await getRoomCover(signal), { url: "" });
});

test("audit reason survives a missing preview", async () => {
  const cover = { url: "", auditStatus: -1, auditReason: "图片模糊" };
  replies.push({ code: 0, data: { cover } });
  assert.deepEqual(await getRoomCover(new AbortController().signal), cover);
});

test("portrait, wide and zoomed crops stay in bounds at 16:9", () => {
  const portrait = { naturalWidth: 800, naturalHeight: 1200 };
  const wide = { naturalWidth: 2000, naturalHeight: 900 };
  assert.deepEqual(cropRect(portrait, 1), {
    left: 0,
    top: 375,
    width: 800,
    height: 450,
    zoom: 1,
  });
  assert.deepEqual(cropRect(wide, 1), {
    left: 200,
    top: 0,
    width: 1600,
    height: 900,
    zoom: 1,
  });
  assert.deepEqual(cropRect(wide, 2, -100, 2000), {
    left: 0,
    top: 450,
    width: 800,
    height: 450,
    zoom: 2,
  });
});

test("reject oversized and mislabeled images before decoding", async () => {
  await assert.rejects(loadCover({ size: 20 * 1024 * 1024 + 1 }), /20 MB/);
  await assert.rejects(
    loadCover(new File(["<svg></svg>"], "a.jpg", { type: "image/jpeg" })),
    /JPG/,
  );
});
