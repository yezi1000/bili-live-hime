import { getUserInfo } from "@/api/user";
import { getAreaList, getRoomId } from "@/api/live";
import { ApiError } from "@/lib/api";
import { useConfigStore } from "@/store/config";

// Chat is optional. Only the account endpoint can invalidate a saved session.
export async function initializeAccount(setStatus: (status: string) => void) {
  const state = useConfigStore.getState();
  if (!state.getCookie("SESSDATA") || !state.getCookie("bili_jct"))
    return false;

  setStatus("获取用户信息...");
  let user;
  try {
    user = await getUserInfo();
  } catch (error) {
    if (!(error instanceof ApiError && error.code === -101)) throw error;
    state.clearAuth();
    return false;
  }

  setStatus("获取直播间信息...");
  const room = await getRoomId(user.mid);
  setStatus("获取分区信息...");
  const areaList = await getAreaList();

  const imageKey = (url: string) =>
    url.slice(url.lastIndexOf("/") + 1, url.lastIndexOf("."));
  const sameRoom =
    state.config.uid === user.mid && state.config.roomId === room.room_id;
  state.updateConfig({
    // Older versions kept stream keys even after clearing the login cookies.
    ...(!sameRoom && { streams: [], isOpenLive: false }),
    uid: user.mid,
    username: user.uname,
    avatar: user.face,
    img_url: imageKey(user.wbi_img.img_url),
    sub_url: imageKey(user.wbi_img.sub_url),
    roomId: room.room_id,
    areaList,
  });
  return true;
}
