# 哔哩哔哩直播姬（仮）
[![GitHub License](https://img.shields.io/github/license/Rsplwe/bili-live-hime?style=flat-square)](https://github.com/Rsplwe/bili-live-hime/blob/main/LICENSE) [![GitHub Workflow Status](https://img.shields.io/github/actions/workflow/status/Rsplwe/bili-live-hime/publish-to-manual-release.yml?branch=main&style=flat-square)](https://github.com/Rsplwe/bili-live-hime/actions/workflows/publish-to-manual-release.yml)

官方直播姬的轻量化、跨平台替代工具，支持 Windows / Linux / MacOS。

## 已支持的功能
- [x] 获取 RTMP / SRT 推流地址及流密钥
- [x] 支持直播间信息修改（标题、分区、封面）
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

### 直播间封面

在「开播设置 → 直播间封面」选择 JPG、PNG 或 WebP 图片（不超过 20 MB）。拖动图片或使用方向键调整位置，用滑块缩放。点击「提交封面」后，应用会把预览区域转为 1280 × 720 的 JPG 上传到 B 站。透明区域使用白色背景。取消不会上传，开播时也不会重复提交。

封面审核由 B 站处理。停留在开播设置时，应用会每 10 秒查询待审核封面的状态，也可以点击「刷新」查看结果及未通过原因。

### 弹幕连接

登录后主窗口会在后台连接弹幕服务器，收到鉴权成功回执后显示「已连接」。如果获取弹幕令牌失败（例如 B 站返回 `-352`），仍可进入开播设置、获取推流信息。稍后点击主窗口底部的「连接弹幕」即可重新获取令牌并连接，无需重复扫码。

### 弹幕总览

主窗口和悬浮窗都可以选择「总览」，同时查看弹幕、醒目留言和在线榜。每个窗口分别记住上次选择，窗口变宽时从上下排列切换到左右分区或三栏。三个区域独立滚动，弹幕可自动滚到底部，醒目留言最新在前。在线榜在总览或在线榜页面可见时每 5 秒刷新一次。

### 弹幕语音播报

在「设置 → 语音播报 · TTS」中选择服务。普通弹幕与醒目留言各有开关、音色和试听按钮，可以只开其中一种。默认都关闭，升级后保留旧版普通弹幕设置。开启后会将昵称、正文及选读的金额发送给所选在线服务。昵称最多 20 个字符，正文最多 60 个字符。

- 普通弹幕读作“小明说，今天玩什么游戏？”。积压时优先保留近期弹幕。
- 醒目留言读作“感谢小明送来的100元醒目留言，主播今天辛苦了。”。可以关闭金额播报。排队中的留言按合成时的设置处理。关闭金额朗读后，Edge 会重新合成尚未播放的含金额语音。Fish Audio 已发出的请求仍可能计费，应用会跳过返回的含金额语音，不会自动重发。当前语音播完后优先按收到顺序朗读醒目留言，普通弹幕不会挤掉它们。

- **Edge TTS** 为默认服务，可选晓晓、云希、曉曼，无需密钥。
- **Fish Audio** 需要[获取 API Key](https://fish.audio/app/developers/get-started/)。粘贴密钥后点击保存或应用。音色 ID 可留空，也可粘贴[我的音色](https://fish.audio/app/my-voices/)中的 Model ID 或形如 `https://fish.audio/m/...` 的链接。默认选用 `s3-pro-free`，受开发者使用限制。手动选择 `s3-pro` 后，试听与播报均会消耗 API 余额。详见[官方快速入门](https://docs.fish.audio/developer-guide/getting-started/quickstart)。

Windows 将密钥保存到当前用户的凭据管理器，点击「移除」可删除。其他系统仅在本次运行中保留密钥。也可在启动前设置环境变量 `FISH_API_KEY`，应用优先使用界面中设置的密钥。请勿把密钥写入项目文件或提交到版本库。

关闭任一开关或更换该类音色只清理该类语音。更换 Fish 音色 ID 后需要重新开启该类播报。切换服务、模型或密钥会关闭两类播报。已发出的请求仍可能计费。Fish Audio 不提前合成下一条。自动播报合成失败时不重试该条，暂停 30 秒后继续处理等待中的醒目留言。期间可以手动试听，试听不会改变自动播报的恢复时间。连续点击同一试听按钮时，合成请求返回前只发送一次。不会自动切换到付费模型。

## 下载

### Windows x64 测试版

推送到 `main` 或创建、更新 PR 时，[check 工作流](https://github.com/yezi1000/bili-live-hime/actions/workflows/check.yml) 会构建 Windows x64 安装包。手动打包时选择 **Run workflow**，选定含此工作流配置的分支并运行。

打开对应的运行记录，在 **Artifacts** 下载 `Bili-Live-Hime-TTS-版本号-x64-构建ID-尝试次数`。压缩包保留 30 天，包含未签名的 NSIS 安装包、`SHA256SUMS.txt` 和 `BUILD-NOTES.md`。请确认构建来源可信后再安装。

Windows 测试版使用 [独立的 Tauri 配置](src-tauri/windows-ci.json) 和 [构建说明](docs/windows-build-notes.md)。更新版本时请同步维护这两个文件。正式 Release 仍通过 `publish` 工作流手动发布。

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
