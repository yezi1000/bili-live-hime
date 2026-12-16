use msedge_tts::tts::{client::tokio_runtime::connect_async, SpeechConfig};
use std::time::Duration;
use tauri::ipc::Response;
use tokio::{sync::Semaphore, time::timeout};

// Leave room for a preview while a previous request is finishing.
static SLOTS: Semaphore = Semaphore::const_new(2);
const TIMEOUT: Duration = Duration::from_secs(12);

fn speech_config(voice: &str) -> Result<SpeechConfig, &'static str> {
    let name = match voice {
        "zh-CN-XiaoxiaoNeural" => {
            "Microsoft Server Speech Text to Speech Voice (zh-CN, XiaoxiaoNeural)"
        }
        "zh-CN-YunxiNeural" => "Microsoft Server Speech Text to Speech Voice (zh-CN, YunxiNeural)",
        "zh-HK-HiuMaanNeural" => {
            "Microsoft Server Speech Text to Speech Voice (zh-HK, HiuMaanNeural)"
        }
        _ => return Err("不支持此音色"),
    };
    Ok(SpeechConfig {
        voice_name: name.to_owned(),
        audio_format: "audio-24khz-48kbitrate-mono-mp3".to_owned(),
        pitch: 0,
        rate: 10,
        volume: 0,
    })
}

// msedge-tts inserts the text into SSML verbatim. Never interpret chat as markup.
fn speech_text(text: &str) -> Result<String, &'static str> {
    if text.chars().count() > crate::MAX_SPEECH_CHARS {
        return Err("播报文本过长");
    }
    let mut escaped = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '&' => escaped.push_str("&amp;"),
            '<' => escaped.push_str("&lt;"),
            '>' => escaped.push_str("&gt;"),
            '\0'..='\u{1f}' | '\u{fffe}' | '\u{ffff}' => escaped.push(' '),
            _ => escaped.push(ch),
        }
    }
    if escaped.trim().is_empty() {
        return Err("播报文本为空");
    }
    Ok(escaped)
}

async fn synthesize(text: &str, voice: &str) -> Result<Vec<u8>, &'static str> {
    let config = speech_config(voice)?;
    let text = speech_text(text)?;
    let _slot = SLOTS.try_acquire().map_err(|_| "语音合成忙，请稍后重试")?;
    timeout(TIMEOUT, async {
        let mut client = connect_async()
            .await
            .map_err(|_| "无法连接 Edge TTS，请检查网络")?;
        let audio = client
            .synthesize(&text, &config)
            .await
            .map_err(|_| "Edge TTS 语音合成失败")?;
        if audio.audio_bytes.is_empty() {
            return Err("Edge TTS 未返回音频");
        }
        Ok(audio.audio_bytes)
    })
    .await
    .map_err(|_| "Edge TTS 合成超时")?
}

#[tauri::command]
pub async fn synthesize_edge_tts(
    window: tauri::Window,
    text: String,
    voice: String,
) -> Result<Response, String> {
    if window.label() != "main" {
        return Err("仅允许主窗口请求播报".into());
    }
    Ok(Response::new(synthesize(&text, &voice).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    const VOICES: [&str; 3] = [
        "zh-CN-XiaoxiaoNeural",
        "zh-CN-YunxiNeural",
        "zh-HK-HiuMaanNeural",
    ];

    #[test]
    fn limits_plain_text_before_escaping() {
        assert!(speech_text(" \0\n\u{ffff}").is_err());
        let full = format!("{}说，{}", "名".repeat(20), "弹".repeat(60));
        assert!(speech_text(&full).is_ok());
        let sc = format!(
            "感谢{}送来的100元醒目留言，{}",
            "名".repeat(20),
            "弹".repeat(60)
        );
        assert!(speech_text(&sc).is_ok());
        assert!(speech_text(&"弹".repeat(crate::MAX_SPEECH_CHARS + 1)).is_err());
        assert_eq!(
            speech_text("A&B <语音>\0").unwrap(),
            "A&amp;B &lt;语音&gt; "
        );
    }

    #[test]
    fn only_accepts_configured_voices() {
        for voice in VOICES {
            let config = speech_config(voice).unwrap();
            let (locale, name) = voice.rsplit_once('-').unwrap();
            assert!(config.voice_name.ends_with(&format!("({locale}, {name})")));
            assert_eq!(config.rate, 10);
        }
        assert!(speech_config("unknown").is_err());
    }

    #[tokio::test]
    #[ignore = "contacts the online Edge speech service"]
    async fn live_voices_return_mp3() {
        let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
        for voice in VOICES {
            let mp3 = synthesize("小明说，今天玩什么游戏？", voice)
                .await
                .unwrap_or_else(|err| panic!("{voice}: {err}"));
            assert!(
                mp3.starts_with(b"ID3")
                    || matches!(mp3.as_slice(), [0xff, b, ..] if b & 0xe0 == 0xe0)
            );
        }
    }
}
