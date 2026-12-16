import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useConfigStore } from "@/store/config";
import {
  stopDanmuSpeech,
  testDanmuSpeech,
  type SpeechKind,
} from "@/utils/danmu-tts";

interface KeyStatus {
  saved: boolean;
  environment: boolean;
  persistent: boolean;
}

const selectStyle = "h-9 min-w-0 rounded-md border bg-background px-2 text-sm";

const disabledChannels = { edgeTtsEnabled: false, superChatTtsEnabled: false };

function SpeechChannel({ kind, ready }: { kind: SpeechKind; ready: boolean }) {
  const config = useConfigStore((s) => s.config);
  const update = useConfigStore((s) => s.updateConfig);
  const sc = kind === "superchat";
  const fish = config.ttsBackend === "fish";
  const enabled = sc ? config.superChatTtsEnabled : config.edgeTtsEnabled;
  const id = sc ? "superchat-tts" : "danmu-tts";
  const label = sc ? "醒目留言" : "普通弹幕";
  return (
    <div className="space-y-2 border-t pt-3">
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>{label}播报</Label>
        <Switch
          id={id}
          checked={enabled}
          disabled={!enabled && !ready}
          onCheckedChange={(checked) =>
            update(
              sc
                ? { superChatTtsEnabled: checked }
                : { edgeTtsEnabled: checked },
            )
          }
        />
      </div>
      <div className="flex items-center gap-2">
        <Label
          htmlFor={id + "-voice"}
          className="shrink-0 text-xs text-muted-foreground">
          {fish ? "音色 ID" : "音色"}
        </Label>
        {fish ? (
          <Input
            id={id + "-voice"}
            className="min-w-0 flex-1"
            value={sc ? config.superChatFishVoiceId : config.fishVoiceId}
            maxLength={128}
            autoComplete="off"
            spellCheck={false}
            placeholder="粘贴音色 ID 或链接，留空使用默认音色"
            onChange={(e) => {
              const voiceId = e.target.value
                .trim()
                .replace(
                  /^https?:\/\/(?:www\.)?fish\.audio\/m\/([a-z0-9_-]+)(?:[/?#].*)?$/i,
                  "$1",
                );
              update(
                sc
                  ? {
                      superChatFishVoiceId: voiceId,
                      superChatTtsEnabled: false,
                    }
                  : { fishVoiceId: voiceId, edgeTtsEnabled: false },
              );
            }}
          />
        ) : (
          <select
            id={id + "-voice"}
            className={selectStyle + " flex-1"}
            value={sc ? config.superChatTtsVoice : config.edgeTtsVoice}
            onChange={(e) =>
              update(
                sc
                  ? { superChatTtsVoice: e.target.value }
                  : { edgeTtsVoice: e.target.value },
              )
            }>
            <option value="zh-CN-XiaoxiaoNeural">晓晓 · 普通话</option>
            <option value="zh-CN-YunxiNeural">云希 · 普通话</option>
            <option value="zh-HK-HiuMaanNeural">曉曼 · 粤语</option>
          </select>
        )}
        <Button
          variant="outline"
          disabled={!ready}
          aria-label={"试听" + label}
          onClick={() => testDanmuSpeech(kind)}>
          {fish && config.fishTtsModel === "s3-pro" ? "付费试听" : "试听"}
        </Button>
      </div>
      {sc && (
        <div className="flex items-center justify-between">
          <Label
            className="text-xs text-muted-foreground"
            htmlFor="superchat-amount">
            朗读醒目留言金额
          </Label>
          <Switch
            id="superchat-amount"
            checked={config.superChatReadAmount}
            onCheckedChange={(checked) =>
              update({ superChatReadAmount: checked })
            }
          />
        </div>
      )}
    </div>
  );
}

export function TtsSettings() {
  const { ttsBackend: backend, fishTtsModel: model } = useConfigStore(
    (s) => s.config,
  );
  const update = useConfigStore((s) => s.updateConfig);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<KeyStatus>();
  const [busy, setBusy] = useState(false);
  const fish = backend === "fish";
  const ready =
    !fish ||
    (!busy && !draft.trim() && (status?.saved || status?.environment) === true);

  useEffect(() => {
    if (!fish) return;
    let stale = false;
    void invoke<KeyStatus>("fish_key_status")
      .then((value) => {
        if (!stale) setStatus(value);
      })
      .catch((error) => {
        if (!stale) toast.error(String(error));
      });
    return () => {
      stale = true;
    };
  }, [fish]);

  async function changeKey(key: string | null) {
    stopDanmuSpeech();
    update(disabledChannels);
    setBusy(true);
    try {
      const value = await invoke<KeyStatus>("set_fish_key", { key });
      setStatus(value);
      setDraft("");
      toast.success(
        key ? "已设置密钥，点击试听可验证连接" : "已移除保存的密钥",
      );
    } catch (error) {
      toast.error(String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardContent className="space-y-4 py-1">
        <h2 className="font-semibold">语音播报 · TTS</h2>
        <div className={fish ? "grid grid-cols-2 gap-3" : "grid"}>
          <div className="grid gap-1.5">
            <Label htmlFor="tts-backend">语音服务</Label>
            <select
              id="tts-backend"
              className={selectStyle}
              value={backend}
              disabled={busy}
              onChange={(e) => {
                setDraft("");
                setStatus(undefined);
                update({
                  ttsBackend: e.target.value === "fish" ? "fish" : "edge",
                  ...disabledChannels,
                });
              }}>
              <option value="edge">Edge TTS</option>
              <option value="fish">Fish Audio</option>
            </select>
          </div>
          {fish && (
            <div className="grid gap-1.5">
              <Label htmlFor="tts-model">模型</Label>
              <select
                id="tts-model"
                className={selectStyle}
                value={model}
                onChange={(e) =>
                  update({
                    fishTtsModel:
                      e.target.value === "s3-pro" ? "s3-pro" : "s3-pro-free",
                    ...disabledChannels,
                  })
                }>
                <option value="s3-pro-free">S3 Pro 免费版（限量）</option>
                <option value="s3-pro">S3 Pro（付费）</option>
              </select>
            </div>
          )}
        </div>
        {fish && (
          <>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="fish-key">API Key</Label>
                <button
                  type="button"
                  className="text-xs underline underline-offset-4"
                  onClick={() =>
                    void openUrl(
                      "https://fish.audio/app/developers/get-started/",
                    )
                  }>
                  获取密钥
                </button>
              </div>
              <div className="flex gap-2">
                <Input
                  type="password"
                  id="fish-key"
                  autoComplete="off"
                  spellCheck={false}
                  value={draft}
                  disabled={busy}
                  maxLength={1024}
                  placeholder={
                    status?.saved
                      ? "已设置，输入新密钥可替换"
                      : status?.environment
                        ? "已使用 FISH_API_KEY"
                        : "粘贴 Fish Audio API Key"
                  }
                  onChange={(e) => setDraft(e.target.value)}
                />
                <Button
                  disabled={busy || !draft.trim()}
                  onClick={() => void changeKey(draft.trim())}>
                  {status?.persistent ? "保存" : "应用"}
                </Button>
                {status?.saved && (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => void changeKey(null)}>
                    移除
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {status &&
                  (status.persistent
                    ? "密钥保存到 Windows 凭据管理器。"
                    : "输入的密钥仅本次运行有效。")}
                也可在启动前设置 FISH_API_KEY。
              </p>
            </div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <p>
                {model === "s3-pro"
                  ? "付费模型的试听和自动播报都会消耗 API 余额。"
                  : "免费版有使用限制，超限后不会自动切换到付费模型。"}
              </p>
              <button
                className="shrink-0 underline"
                type="button"
                onClick={() =>
                  void openUrl("https://fish.audio/app/my-voices/")
                }>
                我的音色
              </button>
            </div>
          </>
        )}
        <SpeechChannel kind="chat" ready={ready} />
        <SpeechChannel kind="superchat" ready={ready} />
        <div className="text-xs leading-5 text-muted-foreground">
          <p>
            当前语音播完后优先读醒目留言。两类播报共用语音服务，音色可分别设置。
          </p>
          <p>
            开启后，昵称、正文和选读的金额会发送给
            {fish ? " Fish Audio " : "微软"}
            合成语音。更换服务、模型或密钥后需重新开启播报。
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
