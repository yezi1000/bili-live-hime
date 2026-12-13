import {
  Sun,
  Moon,
  ExternalLink,
  Bug,
  Folders,
} from "@hugeicons/core-free-icons";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { useConfigStore } from "@/store/config";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@/components/ui/button";
import { HugeiconsIcon } from "@hugeicons/react";
import { testDanmuSpeech } from "@/utils/danmu-tts";

export function MoreSettings() {
  const theme = useConfigStore.getState().config.theme;
  const updateConfig = useConfigStore((state) => state.updateConfig);
  const enabled = useConfigStore((s) => s.config.edgeTtsEnabled);
  const voice = useConfigStore((s) => s.config.edgeTtsVoice);

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="flex items-center justify-between py-1">
          <div className="flex items-center gap-3">
            {theme === "dark" ? (
              <HugeiconsIcon
                icon={Moon}
                className="h-5 w-5 text-muted-foreground"
              />
            ) : (
              <HugeiconsIcon
                icon={Sun}
                className="h-5 w-5 text-muted-foreground"
              />
            )}
            <div>
              <Label htmlFor="notifications" className="cursor-pointer">
                深色模式
              </Label>
              <p className="text-xs text-muted-foreground">顾名思义（</p>
            </div>
          </div>
          <Switch
            id="notifications"
            checked={theme === "dark"}
            onCheckedChange={(checked) =>
              updateConfig({ theme: checked ? "dark" : "light" })
            }
          />
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-3 py-1">
          <div className="flex items-center justify-between">
            <Label htmlFor="danmu-tts">Edge TTS 弹幕播报</Label>
            <Switch
              id="danmu-tts"
              checked={enabled}
              onCheckedChange={(checked) => updateConfig({ edgeTtsEnabled: checked })}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            开启后将普通弹幕正文发送给微软在线合成语音。切换音色或试听会清空队列。
          </p>
          <div className="flex items-center gap-3">
            <select
              aria-label="播报音色"
              className="rounded-md border bg-background p-2 text-sm"
              value={voice}
              onChange={(e) => updateConfig({ edgeTtsVoice: e.target.value })}>
              <option value="zh-CN-XiaoxiaoNeural">晓晓 · 普通话</option>
              <option value="zh-CN-YunxiNeural">云希 · 普通话</option>
              <option value="zh-HK-HiuMaanNeural">曉曼 · 粤语</option>
            </select>
            <Button variant="outline" disabled={!enabled} onClick={testDanmuSpeech}>
              试听
            </Button>
          </div>
        </CardContent>
      </Card>
      <div className="space-y-1">
        <Button
          variant="ghost"
          className="h-auto w-full justify-between py-3"
          onClick={() => {
            openUrl("https://github.com/Rsplwe/bili-live-hime/issues");
          }}>
          <div className="flex items-center gap-3">
            <HugeiconsIcon
              icon={Bug}
              className="h-5 w-5 text-muted-foreground"
            />
            <span className="text-sm">报告错误</span>
          </div>
          <HugeiconsIcon
            icon={ExternalLink}
            className="h-4 w-4 text-muted-foreground"
          />
        </Button>
        <Button
          variant="ghost"
          className="h-auto w-full justify-between py-3"
          onClick={() => {
            openUrl("https://github.com/Rsplwe/bili-live-hime");
          }}>
          <div className="flex items-center gap-3">
            <HugeiconsIcon
              icon={Folders}
              className="h-5 w-5 text-muted-foreground"
            />
            <span className="text-sm">项目主页</span>
          </div>
          <HugeiconsIcon
            icon={ExternalLink}
            className="h-4 w-4 text-muted-foreground"
          />
        </Button>
      </div>

      <Separator />
      <div className="space-y-1 text-center">
        <p className="pb-2 text-xs text-muted-foreground">
          本项目为<b>非官方实现</b>，与哔哩哔哩官方无任何关联
        </p>
        <p className="text-xs text-muted-foreground">哔哩哔哩直播姬（仮）</p>
        <p className="text-xs text-muted-foreground">Created by Rsplwe</p>
      </div>
    </div>
  );
}
