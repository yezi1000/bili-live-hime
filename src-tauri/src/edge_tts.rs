use std::{process::Stdio, time::Duration};
use tauri::ipc::Response;
use tokio::{io::AsyncWriteExt, process::Command, sync::Semaphore, time::timeout};

// Allow one new request while a cancelled one finishes.
static SLOTS: Semaphore = Semaphore::const_new(2);

#[tauri::command]
pub async fn synthesize_edge_tts(
    window: tauri::Window,
    text: String,
    voice: String,
) -> Result<Response, String> {
    if window.label() != "main" || text.trim().is_empty() || text.chars().count() > 60 {
        return Err("无效的播报请求".into());
    }
    match voice.as_str() {
        "zh-CN-XiaoxiaoNeural" | "zh-CN-YunxiNeural" | "zh-HK-HiuMaanNeural" => {}
        _ => return Err("不支持此音色".into()),
    }
    let _slot = SLOTS.try_acquire().map_err(|_| "语音合成忙，请稍后重试")?;
    let python = std::env::var_os("BILI_TTS_PYTHON").unwrap_or_else(|| {
        if cfg!(windows) { "python".into() } else { "python3".into() }
    });
    let mut cmd = Command::new(python);
    // Python 3.11+. Pass user text strictly through standard input.
    cmd.args(["-X", "utf8", "-P", "-m", "edge_tts", "--file", "-", "--voice"])
        .arg(voice)
        .args(["--rate=+10%", "--write-media", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);

    let mut child = cmd.spawn().map_err(|_| "找不到 Python，请检查 BILI_TTS_PYTHON")?;
    let mut stdin = child.stdin.take().ok_or("无法打开语音合成输入")?;
    stdin.write_all(text.as_bytes()).await.map_err(|_| "写入播报文本失败")?;
    drop(stdin);
    let output = timeout(Duration::from_secs(12), child.wait_with_output())
        .await
        .map_err(|_| "Edge TTS 合成超时")?
        .map_err(|_| "读取 Edge TTS 音频失败")?;
    if !output.status.success() || output.stdout.is_empty() {
        return Err("合成失败，请检查 Python 3.11+、edge-tts 和网络连接".into());
    }
    Ok(Response::new(output.stdout))
}
