import { create } from "zustand";
import { type Comment } from "@/types/comment";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { InteractWordV2 } from "@/protos/InteractWordV2";
import { toast } from "sonner";
import { getRoomToken } from "@/api/live";
import { ApiError } from "@/lib/api";
import { useConfigStore } from "@/store/config";
import {
  enqueueDanmu,
  enqueueSuperChat,
  stopDanmuSpeech,
} from "@/utils/danmu-tts";

interface MessageEvent {
  payload: string;
}

interface ConnectionEvent {
  status: string;
}

interface ErrorEvent {
  error: string;
}

function base64ToBytes(base64: string) {
  const binString = atob(base64);
  return Uint8Array.from(binString, (m) => m.codePointAt(0) || 0);
}

interface WsState {
  connected: boolean;
  connecting: boolean;
  regularMessages: Comment[];
  superChats: Comment[];
  watchedUser: number;
  popularity: number;
  onlineCount: number;
  messageId: number;

  initListeners: () => Promise<() => void>;

  connect: () => Promise<void>;
  disconnect: () => Promise<void>;

  setWatchedUser: (v: number) => void;
  setPopularity: (v: number) => void;
  setOnlineCount: (v: number) => void;

  addMessage: (msg: Comment) => void;
}

let pending: AbortController | undefined;

export const useWsStore = create<WsState>((set, get) => ({
  connected: false,
  connecting: false,
  regularMessages: [],
  superChats: [],
  watchedUser: 0,
  popularity: 0,
  onlineCount: 0,
  messageId: 0,

  setOnlineCount: (v) => set({ onlineCount: v }),

  setWatchedUser: (v) => set({ watchedUser: v }),
  setPopularity: (v) => set({ popularity: v }),

  initListeners: async () => {
    const unlistenSuccess = await listen<ConnectionEvent>(
      "connection-success",
      (event) => {
        console.log("Connected:", event.payload);
        set({ connected: true, connecting: false });
      },
    );

    const unlistenClosed = await listen<ConnectionEvent>(
      "connection-closed",
      (event) => {
        console.log("Disconnected:", event.payload);
        stopDanmuSpeech();
        set({ connected: false, connecting: false });
      },
    );

    const unlistenMessage = await listen<MessageEvent>(
      "message-received",
      (event) => {
        const { payload } = event.payload;
        const obj = JSON.parse(payload);
        switch (obj["cmd"]) {
          case "DANMU_MSG": {
            const info = obj.info;
            const message = info?.[1];
            if (typeof message !== "string") break;
            const user = info[0]?.[15]?.user?.base;
            const username =
              [user?.name, info[2]?.[1]].find(
                (name) => typeof name === "string" && name.trim(),
              ) ?? "观众";
            set((state) => ({
              messageId: state.messageId + 1,
              regularMessages: [
                ...state.regularMessages,
                {
                  id: String(state.messageId + 1),
                  username,
                  message,
                  timestamp: new Date(),
                  type: "chat",
                  avatar: user?.face,
                },
              ],
            }));
            enqueueDanmu(username, message);
            break;
          }
          case "WATCHED_CHANGE":
            set(() => ({
              watchedUser: obj["data"]["num"],
            }));
            break;
          case "INTERACT_WORD_V2": {
            const pbObj = InteractWordV2.fromBinary(
              base64ToBytes(obj["data"]["pb"]),
            );
            set((state) => ({
              messageId: state.messageId + 1,
              regularMessages: [
                ...state.regularMessages,
                {
                  id: String(state.messageId + 1),
                  username: pbObj.uname,
                  message: "进入直播间",
                  timestamp: new Date(),
                  type: "enter",
                },
              ],
            }));
            break;
          }
          case "ONLINE_RANK_COUNT": {
            set(() => ({
              onlineCount: obj["data"]["count"],
            }));
            break;
          }
          case "SEND_GIFT":
            set((state) => ({
              messageId: state.messageId + 1,
              regularMessages: [
                ...state.regularMessages,
                {
                  id: String(state.messageId + 1),
                  username: obj["data"]["uname"],
                  message: "",
                  timestamp: new Date(),
                  type: "gift",
                  giftName: obj["data"]["giftName"],
                  giftCount: obj["data"]["num"],
                },
              ],
            }));
            break;
          case "SUPER_CHAT_MESSAGE": {
            const data = obj.data;
            if (typeof data?.message !== "string") break;
            const username =
              typeof data.user_info?.uname === "string"
                ? data.user_info.uname
                : "观众";
            const amount = Number(data.price);
            set((state) => ({
              messageId: state.messageId + 1,
              superChats: [
                ...state.superChats,
                {
                  id: String(state.messageId + 1),
                  username,
                  avatar: data.user_info?.face,
                  message: data.message,
                  timestamp: new Date(),
                  amount,
                  type: "superchat",
                },
              ],
            }));
            enqueueSuperChat(username, data.message, amount);
            break;
          }
          default:
            console.log("unknown cmd:" + payload);
            break;
        }
      },
    );

    const unlistenError = await listen<ErrorEvent>(
      "connection-error",
      (event) => {
        toast.error(event.payload.error, { id: "danmu-connection" });
      },
    );

    try {
      const connected = await invoke<boolean>("comment_is_connected");
      if (!get().connecting) set({ connected });
    } catch (error) {
      console.error("Failed to query comment connection status:", error);
    }

    return () => {
      unlistenSuccess();
      unlistenClosed();
      unlistenMessage();
      unlistenError();
    };
  },
  connect: async () => {
    if (get().connected || get().connecting) return;
    const { uid, roomId } = useConfigStore.getState().config;
    if (!uid || !roomId) {
      toast.error("未获取到直播间，请确认已开通直播间");
      return;
    }
    const request = new AbortController();
    pending = request;
    set({ connecting: true });
    const timer = setTimeout(() => request.abort(), 10000);
    try {
      const token = await getRoomToken(roomId, request.signal);
      if (pending !== request) return;
      request.signal.throwIfAborted();
      const current = useConfigStore.getState().config;
      if (
        current.uid !== uid ||
        current.roomId !== roomId ||
        !current.cookies.length
      ) {
        set({ connecting: false });
        return;
      }
      // Rust reports success only after the server accepts this credential.
      await invoke("comment_connect", {
        host: "broadcastlv.chat.bilibili.com",
        port: 2243,
        uid,
        room: roomId,
        token,
      });
    } catch (error) {
      if (pending !== request) return;
      set({ connecting: false });
      const reason = request.signal.aborted
        ? "获取弹幕令牌超时"
        : error instanceof ApiError
          ? `B 站未能提供弹幕令牌（${error.code}）`
          : "弹幕连接失败";
      toast.error(`${reason}，可稍后点击底部「连接弹幕」重试`, {
        id: "danmu-connection",
      });
    } finally {
      clearTimeout(timer);
      if (pending === request) pending = undefined;
    }
  },
  disconnect: async () => {
    pending?.abort();
    pending = undefined;
    set({ connecting: true });
    try {
      await invoke("comment_disconnect");
      stopDanmuSpeech();
      set({ connecting: false, connected: false });
    } catch (error) {
      toast.error(`disconnect error: ${(error as Error).message}`);
      set({ connecting: false });
    }
  },
  addMessage: (msg) =>
    set((state) => ({
      regularMessages:
        msg.type !== "superchat"
          ? [...state.regularMessages, msg]
          : state.regularMessages,
      superChats:
        msg.type === "superchat"
          ? [...state.superChats, msg]
          : state.superChats,
    })),
}));
