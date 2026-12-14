# 哔哩哔哩直播姬（仮）
[![GitHub License](https://img.shields.io/github/license/Rsplwe/bili-live-hime?style=flat-square)](https://github.com/Rsplwe/bili-live-hime/blob/main/LICENSE) [![GitHub Workflow Status](https://img.shields.io/github/actions/workflow/status/Rsplwe/bili-live-hime/publish-to-manual-release.yml?branch=main&style=flat-square)](https://github.com/Rsplwe/bili-live-hime/actions/workflows/publish-to-manual-release.yml)

官方直播姬的轻量化、跨平台替代工具，支持 Windows / Linux / MacOS。

## 已支持的功能
- [x] 获取 RTMP / SRT 推流地址及流密钥
- [x] 支持直播间信息修改 （标题、分区）  
- [x] 直播间弹幕推送
- [x] 弹幕语音播报（Edge TTS 或 Fish Audio）
- [x] 观众进入提示
- [x] 打赏礼物推送
- [x] 观众人次统计
- [x] 弹幕发送
- [x] 夜间模式
- [x] SuperChat 提示
- [x] 房间管理
  - [x] 房管设置
  - [x] 禁言设置
  - [x] 黑名单设置
  - [x] 屏蔽词
- [x] 在线榜单
- [x] 在线观众/观看人次 显示

## TODO
- [ ] 大航海加入提示 
- [ ] 直播间封面设置


## 截图
<p align="center">
  <img src="imgs/screen_1.jpg" width="45%" />
  <img src="imgs/screen_2.jpg" width="45%" />
</p>
<p align="center">
  <img src="imgs/screen_3.jpg" width="45%" />
  <img src="imgs/screen_4.jpg" width="45%" />
</p>
<p align="center">
  <img src="imgs/screen_5.jpg" width="45%" />
  <img src="imgs/screen_6.jpg" width="45%" />
</p>

## 使用说明
1. 登入哔哩哔哩账号（扫码 / Cookie）
2. 获取直播间推流地址与流密钥
3. 将推流信息填入 OBS / 其他推流软件

### 弹幕语音播报

在「设置 → 弹幕语音播报」中选择语音服务。可先点击「试听」，确认音色后再打开自动播报。默认关闭，开启后按“小明说，今天玩什么游戏？”的格式播报普通弹幕。昵称最多 20 个字符，正文最多 60 个字符。所选服务会收到待合成的昵称和正文，需要联网。

- **Edge TTS** 为默认服务，可选晓晓、云希、曉曼，无需密钥。
- **Fish Audio** 需要[获取 API Key](https://fish.audio/app/developers/get-started/)。粘贴密钥后点击保存或应用。音色 ID 可留空，也可粘贴[我的音色](https://fish.audio/app/my-voices/)中的 Model ID 或形如 `https://fish.audio/m/...` 的链接。默认选用 `s3-pro-free`，受开发者使用限制。手动选择 `s3-pro` 后，试听与播报均会消耗 API 余额。详见[官方快速入门](https://docs.fish.audio/developer-guide/getting-started/quickstart)。

Windows 将密钥保存到当前用户的凭据管理器，点击「移除」可删除。其他系统仅在本次运行中保留密钥。也可在启动前设置环境变量 `FISH_API_KEY`，应用优先使用界面中设置的密钥。请勿把密钥写入项目文件或提交到版本库。

切换服务、修改 Fish Audio 设置或关闭开关会停止播放并清空队列。已经发出的请求仍可能计费。Fish Audio 不提前合成下一条，出错后暂停接收新播报 30 秒，期间可手动试听。不会自动切换到其他服务或付费模型。

## 下载

### 预编译版本
* [Release](https://github.com/Rsplwe/bili-live-hime/releases/latest)

### 从源码运行

#### 构建依赖
- **Node.js** ≥ 18  
- **Rust**（stable）

#### Clone
```bash
git clone https://github.com/Rsplwe/bili-live-hime.git
cd bili-live-hime
npm install
```

#### 开发模式
```bash
npm run tauri dev
```

#### 构建发布版本
```bash
npm run tauri build
```
构建产物位于：
`src-tauri/target/release/` 或 `src-tauri/target/release/bundle/`

## 参考项目
- [**SocialSisterYi/bilibili-API-collect**](https://github.com/SocialSisterYi/bilibili-API-collect)
