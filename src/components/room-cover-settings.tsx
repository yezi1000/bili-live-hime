import { useCallback, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  getRoomCover,
  submitRoomCover,
  type RoomCover,
} from "@/api/room-cover";
import { useConfigStore } from "@/store/config";
import { cropRect, encodeCover, loadCover } from "@/utils/cover-image";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function coverStatus(cover: RoomCover) {
  if (cover.auditStatus === -1) {
    return cover.auditReason
      ? `审核未通过 · ${cover.auditReason}`
      : "审核未通过";
  }
  if (!cover.url) return "暂未设置";
  switch (cover.auditStatus) {
    case 0:
      return "审核中";
    case 1:
      return "审核通过";
    default:
      return "已提交，等待审核结果";
  }
}

export function RoomCoverSettings() {
  const { uid, roomId } = useConfigStore((s) => s.config);
  const queryClient = useQueryClient();
  const queryKey = ["room-cover", uid, roomId];
  const { data, isError, refetch, isFetching } = useQuery({
    queryKey,
    queryFn: ({ signal }) => getRoomCover(signal),
    enabled: !!uid && !!roomId,
    retry: false,
    refetchInterval: ({ state }) => {
      const cover = state.data;
      return !state.error &&
        cover?.url &&
        (cover.auditStatus === 0 || cover.auditStatus === undefined)
        ? 10000
        : false;
    },
  });
  const fileInput = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [image, setImage] = useState<HTMLImageElement>();
  const [failedUrl, setFailedUrl] = useState("");

  async function selectFile(file: File) {
    setReading(true);
    try {
      setImage(await loadCover(file));
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="flex items-center gap-4">
      <div className="flex aspect-video w-32 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-xs text-muted-foreground">
        {data?.url && failedUrl !== data.url ? (
          <img
            src={data.url}
            alt="直播间封面"
            referrerPolicy="no-referrer"
            className="size-full object-cover"
            onError={() => setFailedUrl(data.url)}
          />
        ) : data?.url ? (
          "预览加载失败"
        ) : (
          "16 ∶ 9"
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="text-sm font-medium">直播间封面</div>
        <p
          className={`text-xs wrap-anywhere ${isError || data?.auditStatus === -1 ? "text-destructive" : "text-muted-foreground"}`}
          role="status">
          {!roomId
            ? "尚未开通直播间"
            : isError
              ? "读取封面失败，请刷新"
              : data
                ? coverStatus(data)
                : "正在读取封面…"}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="ghost"
          disabled={!roomId || isFetching}
          onClick={() => {
            setFailedUrl("");
            void refetch();
          }}>
          刷新
        </Button>
        <input
          hidden
          type="file"
          ref={fileInput}
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void selectFile(file);
          }}
        />
        <Button
          variant="outline"
          size="sm"
          disabled={reading || !roomId}
          onClick={() => fileInput.current?.click()}>
          {reading ? "读取中…" : data?.url ? "更换封面" : "选择封面"}
        </Button>
      </div>
      {image && (
        <CoverEditor
          image={image}
          onClose={() => setImage(undefined)}
          onSubmitted={async (cover) => {
            await queryClient.cancelQueries({ queryKey });
            queryClient.setQueryData(queryKey, cover);
            setFailedUrl("");
            setImage(undefined);
            toast.success("封面已提交，审核结果以 B 站为准");
          }}
        />
      )}
    </div>
  );
}

function CoverEditor({
  image,
  onClose,
  onSubmitted,
}: {
  image: HTMLImageElement;
  onClose: () => void;
  onSubmitted: (cover: RoomCover) => Promise<void>;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [rect, setRect] = useState(() => cropRect(image, 1));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const drag = useRef<{ x: number; y: number } | null>(null);
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;

  const draw = useCallback(
    (node: HTMLCanvasElement | null) => {
      canvas.current = node;
      const context = node?.getContext("2d");
      if (!context) return;
      context.fillStyle = "white";
      context.fillRect(0, 0, 1280, 720);
      context.drawImage(
        image,
        rect.left,
        rect.top,
        rect.width,
        rect.height,
        0,
        0,
        1280,
        720,
      );
    },
    [image, rect],
  );

  async function submit() {
    if (saving || !canvas.current) return;
    setSaving(true);
    setError("");
    try {
      const jpeg = await encodeCover(canvas.current);
      const cover = await submitRoomCover(jpeg);
      await onSubmitted(cover);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "网络请求失败，请刷新封面状态后重试",
      );
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}>
      <DialogContent
        showCloseButton={!saving}
        className="max-h-[95vh] gap-4 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>调整直播间封面</DialogTitle>
          <DialogDescription>
            拖动图片或使用方向键调整位置。将提交 1280 × 720 的 JPG 图片。
          </DialogDescription>
        </DialogHeader>
        <canvas
          width={1280}
          height={720}
          ref={draw}
          tabIndex={0}
          aria-label="封面裁剪预览，方向键移动图片"
          className="w-full cursor-grab touch-none rounded-lg focus-visible:ring-2 active:cursor-grabbing"
          onPointerDown={(e) => {
            if (saving || !e.isPrimary) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY };
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
          onPointerMove={(e) => {
            if (
              !drag.current ||
              saving ||
              !e.currentTarget.hasPointerCapture(e.pointerId)
            )
              return;
            const scale = rect.width / e.currentTarget.clientWidth;
            const dx = (drag.current.x - e.clientX) * scale;
            const dy = (drag.current.y - e.clientY) * scale;
            drag.current = { x: e.clientX, y: e.clientY };
            setRect((prev) =>
              cropRect(
                image,
                prev.zoom,
                prev.left + prev.width / 2 + dx,
                prev.top + prev.height / 2 + dy,
              ),
            );
          }}
          onKeyDown={(e) => {
            if (saving) return;
            const dx =
              Number(e.key === "ArrowLeft") - Number(e.key === "ArrowRight");
            const dy =
              Number(e.key === "ArrowUp") - Number(e.key === "ArrowDown");
            if (!dx && !dy) return;
            e.preventDefault();
            setRect(
              cropRect(
                image,
                rect.zoom,
                centerX + (dx * rect.width) / 50,
                centerY + (dy * rect.height) / 50,
              ),
            );
          }}
        />
        <div className="flex items-center gap-3">
          <label htmlFor="cover-zoom">缩放</label>
          <input
            type="range"
            min="1"
            max="3"
            step="0.01"
            value={rect.zoom}
            id="cover-zoom"
            disabled={saving}
            className="flex-1 accent-primary"
            onChange={(e) =>
              setRect(cropRect(image, e.target.valueAsNumber, centerX, centerY))
            }
          />
          <span className="text-xs tabular-nums">
            {Math.round(rect.zoom * 100)}%
          </span>
          <Button
            size="sm"
            variant="ghost"
            disabled={saving}
            onClick={() => setRect(cropRect(image, 1))}>
            重置
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-xs break-all text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button onClick={submit} disabled={saving}>
            {saving ? "提交中…" : "提交封面"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
