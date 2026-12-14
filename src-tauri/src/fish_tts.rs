use crate::fish_key;
use reqwest::{Client, RequestBuilder};
use serde_json::json;
use std::{sync::OnceLock, time::Duration};
use tauri::ipc::Response;
use tokio::sync::Semaphore;

const ENDPOINT: &str = "https://api.fish.audio/v1/tts";
const MAX_BYTES: usize = 2 * 1024 * 1024;
static SLOTS: Semaphore = Semaphore::const_new(2);
static CLIENT: OnceLock<Result<Client, &'static str>> = OnceLock::new();

fn client() -> Result<&'static Client, &'static str> {
    CLIENT
        .get_or_init(|| {
            Client::builder()
                .https_only(true)
                .redirect(reqwest::redirect::Policy::none())
                .retry(reqwest::retry::never())
                .timeout(Duration::from_secs(12))
                .build()
                .map_err(|_| "无法初始化 Fish Audio 客户端")
        })
        .as_ref()
        .map_err(|e| *e)
}

fn request(
    client: &Client,
    key: &str,
    text: &str,
    model: &str,
    reference_id: &str,
) -> Result<RequestBuilder, &'static str> {
    // An unrecognized model can select the paid default on the server.
    if !matches!(model, "s3-pro-free" | "s3-pro") {
        return Err("请选择有效的 Fish Audio 模型");
    }
    if text.trim().is_empty() || text.chars().count() > crate::MAX_SPEECH_CHARS {
        return Err("播报文本为空或过长");
    }
    let id = reference_id.trim();
    if id.len() > 128
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
    {
        return Err("请填写 Fish Audio 音色 ID，或留空使用默认音色");
    }
    // Audience messages are plain speech, not Fish speaker or style directives.
    let plain = text.replace(['<', '>', '[', ']'], " ");
    let mut body = json!({ "text": plain, "format": "mp3" });
    if !id.is_empty() {
        body["reference_id"] = json!(id);
    }
    Ok(client
        .post(ENDPOINT)
        .bearer_auth(key)
        .header("model", model)
        .json(&body))
}

fn api_error(code: u16) -> &'static str {
    match code {
        400 | 404 | 422 => "Fish Audio 请求无效，请检查音色 ID 和模型",
        401 => "Fish Audio API Key 无效，请重新设置",
        402 => "Fish Audio 额度不足，请切换到免费模型或检查账户余额",
        403 => "Fish Audio 无权使用该模型或音色",
        429 => "Fish Audio 请求过于频繁，请稍后再试",
        _ => "Fish Audio 服务暂时不可用",
    }
}

async fn read_audio(mut response: reqwest::Response) -> Result<Vec<u8>, &'static str> {
    if !response.status().is_success() {
        return Err(api_error(response.status().as_u16()));
    }
    let mut audio = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Fish Audio 音频接收失败")?
    {
        if audio.len() + chunk.len() > MAX_BYTES {
            return Err("Fish Audio 音频过大");
        }
        audio.extend_from_slice(&chunk);
    }
    if audio.len() < 4
        || !(audio.starts_with(b"ID3") || (audio[0] == 0xff && audio[1] & 0xe0 == 0xe0))
    {
        return Err("Fish Audio 未返回有效的 MP3 音频");
    }
    Ok(audio)
}

#[tauri::command]
pub async fn synthesize_fish_tts(
    window: tauri::Window,
    text: String,
    model: String,
    reference_id: String,
) -> Result<Response, String> {
    if window.label() != "main" {
        return Err("仅允许主窗口请求播报".into());
    }
    let _slot = SLOTS.try_acquire().map_err(|_| "语音合成忙，请稍后重试")?;
    let key = fish_key::get()?;
    let response = request(client()?, &key, &text, &model, &reference_id)?
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "Fish Audio 合成超时"
            } else {
                "无法连接 Fish Audio，请检查网络"
            }
        })?;
    Ok(Response::new(read_audio(response).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn request_matches_fish_rest_api() {
        let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
        let client = client().unwrap();
        for (model, id) in [("s3-pro-free", ""), ("s3-pro", "test-id")] {
            let req = request(client, "fake-key", "小明说，你好", model, id)
                .unwrap()
                .build()
                .unwrap();
            assert_eq!(req.url().as_str(), ENDPOINT);
            assert_eq!(req.method(), reqwest::Method::POST);
            assert_eq!(req.headers()["authorization"], "Bearer fake-key");
            assert_eq!(req.headers()["model"], model);
            assert_eq!(req.headers()["content-type"], "application/json");
            let data: serde_json::Value =
                serde_json::from_slice(req.body().unwrap().as_bytes().unwrap()).unwrap();
            assert_eq!(data["text"], "小明说，你好");
            assert_eq!(data["format"], "mp3");
            assert_eq!(
                data.get("reference_id").and_then(|v| v.as_str()),
                (!id.is_empty()).then_some(id)
            );
            assert!(data.get("latency").is_none());
        }
        assert!(request(client, "fake-key", "test", "unknown", "").is_err());
        assert!(request(client, "fake-key", "test", "s3-pro-free", "bad id").is_err());
    }

    #[tokio::test]
    async fn rejects_errors_and_non_audio_without_echoing_server_body() {
        fn response(status: u16, body: Vec<u8>) -> reqwest::Response {
            tauri::http::Response::builder()
                .status(status)
                .body(body)
                .unwrap()
                .into()
        }
        for code in [400, 401, 402, 403, 429, 503] {
            let result = read_audio(response(code, b"private".to_vec())).await;
            assert_eq!(result.unwrap_err(), api_error(code));
        }
        for body in [
            vec![],
            b"{}".to_vec(),
            b"<html>error".to_vec(),
            vec![0; MAX_BYTES + 1],
        ] {
            assert!(read_audio(response(200, body)).await.is_err());
        }
        for body in [b"ID3\x04\x00".to_vec(), vec![0xff, 0xfb, 0x90, 0x00]] {
            assert_eq!(read_audio(response(200, body.clone())).await.unwrap(), body);
        }
    }
}
