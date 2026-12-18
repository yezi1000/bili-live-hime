import { request } from "@/lib/api";
import { appSign } from "@/lib/app-sign";
import { useConfigStore } from "@/store/config";

const LIVE = "https://api.live.bilibili.com";
const PRE_LIVE = "/xlive/app-blink/v1/preLive";
const headers = {
  Origin: "https://live.bilibili.com",
  Referer: "https://live.bilibili.com/",
};

export interface RoomCover {
  url: string;
  auditStatus?: number;
  auditReason?: string;
}

function coverUrl(value: string): string {
  const url = new URL(value, "https://live.bilibili.com");
  if (
    !["http:", "https:"].includes(url.protocol) ||
    !url.hostname.endsWith(".hdslb.com") ||
    url.username ||
    url.password ||
    url.port
  ) {
    throw new Error("B 站返回的封面地址无效");
  }
  url.protocol = "https:";
  return url.href;
}

export async function getRoomCover(signal: AbortSignal): Promise<RoomCover> {
  const query = appSign({
    cover: "true",
    liveDirectionType: "0",
    platform: "pc_link",
    mobi_app: "pc_link",
    build: "1",
    ts: String(Math.floor(Date.now() / 1000)),
  });
  const { cover } = await request<{ cover?: RoomCover }>(
    LIVE,
    `${PRE_LIVE}/PreLive?${query}`,
    { headers, signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) },
  );
  // Rejected covers may have a reason but no longer have a preview URL.
  return { ...cover, url: cover?.url ? coverUrl(cover.url) : "" };
}

export async function submitRoomCover(image: Blob): Promise<RoomCover> {
  const { config, getCookie } = useConfigStore.getState();
  const csrf = getCookie("bili_jct");
  if (!config.roomId || !config.uid || !csrf || !getCookie("SESSDATA")) {
    throw new Error("请重新登录并确认已开通直播间");
  }

  const form = new FormData();
  form.set("bucket", "live");
  form.set("dir", "new_room_cover");
  form.set("file", image, "cover.jpg");
  const { location } = await request<{ location: string }>(
    "https://api.bilibili.com",
    `/x/upload/web/image?csrf=${encodeURIComponent(csrf)}`,
    { method: "POST", headers, body: form, signal: AbortSignal.timeout(30000) },
  );
  const url = coverUrl(location);

  // UpdatePreLiveInfo targets the logged-in account, not a room ID.
  const current = useConfigStore.getState();
  if (
    current.config.uid !== config.uid ||
    current.config.roomId !== config.roomId ||
    current.getCookie("bili_jct") !== csrf ||
    !current.getCookie("SESSDATA")
  ) {
    throw new Error("登录信息已变更，请重新选择封面");
  }
  await request(LIVE, `${PRE_LIVE}/UpdatePreLiveInfo`, {
    method: "POST",
    headers,
    signal: AbortSignal.timeout(15000),
    data: {
      platform: "pc_link",
      mobi_app: "pc_link",
      build: "1",
      cover: url,
      csrf,
      csrf_token: csrf,
    },
  });
  // The update response contains title moderation fields. Only PreLive
  // returns the actual cover moderation result.
  return { url };
}
