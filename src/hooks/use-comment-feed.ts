import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getContributionRank } from "@/api/live";
import { useConfigStore } from "@/store/config";

const feeds = ["all", "superchat", "audience", "overview"] as const;
type Feed = (typeof feeds)[number];

function isFeed(value: string | null): value is Feed {
  return feeds.some((feed) => feed === value);
}

export function useCommentFeed(windowName: "main" | "comments") {
  const storageKey = "comments-feed-" + windowName;
  const [feed, setFeed] = useState<Feed>(() => {
    const saved = localStorage.getItem(storageKey);
    return isFeed(saved) ? saved : "all";
  });
  function selectFeed(next: string) {
    if (!isFeed(next)) return;
    setFeed(next);
    localStorage.setItem(storageKey, next);
  }
  return [feed, selectFeed] as const;
}

export function useCommentRank(feed: Feed) {
  const { uid, roomId } = useConfigStore((s) => s.config);
  const [visible, setVisible] = useState(false);
  const needsRank = feed === "audience" || feed === "overview";
  useEffect(() => {
    if (!needsRank) return;
    // The detached webview stays mounted when docked, even with its last tab selected.
    const appWindow = getCurrentWindow();
    let generation = 0;
    async function refresh() {
      const version = ++generation;
      const shown =
        !document.hidden &&
        (await appWindow.isVisible()) &&
        !(await appWindow.isMinimized());
      if (version === generation) setVisible(shown);
    }
    void refresh();
    const unlisten = appWindow.listen("comments-visibility", refresh);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("resize", refresh);
    return () => {
      generation++;
      void unlisten.then((dispose) => dispose());
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("resize", refresh);
    };
  }, [needsRank]);
  const enabled = needsRank && visible && !!uid && !!roomId;
  const {
    data: rank = [],
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["contribution-rank", uid, roomId],
    queryFn: getContributionRank,
    enabled,
    refetchInterval: enabled ? 5000 : false,
    refetchOnWindowFocus: false,
    select: (data) => data.item ?? [],
  });

  const hint = isLoading
    ? "正在加载在线榜…"
    : isError
      ? "在线榜加载失败，稍后重试"
      : !rank.length
        ? "暂无在线榜数据"
        : "";
  return { rank, hint, isLoading, isError };
}
