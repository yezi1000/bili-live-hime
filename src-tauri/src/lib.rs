mod commands;
mod connection;
mod edge_tts;
mod fish_key;
mod fish_tts;
mod utils;

use crate::commands::{comment_connect, comment_disconnect, comment_is_connected};
use std::sync::Arc;
use tauri::{Manager, PhysicalPosition, RunEvent, WindowEvent};
use tokio::sync::Mutex;

// Nickname, Super Chat introduction (including price), and message body.
const MAX_SPEECH_CHARS: usize = 20 + 32 + 60;

#[derive(Default)]
pub struct ConnectionState {
    handle: Option<tokio::task::JoinHandle<()>>,
    authenticated: bool,
}

pub type AppState = Arc<Mutex<ConnectionState>>;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // The HTTP plugin and Edge TTS enable different rustls providers.
    // Select one before either client opens its first TLS connection.
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let app = tauri::Builder::default()
        .manage(AppState::default())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            if let Some(window) = app.get_webview_window("comments") {
                if let Some(monitor) = window.primary_monitor()? {
                    let monitor_position = monitor.position();
                    let monitor_size = monitor.size();
                    let window_size = window.outer_size()?;
                    let margin = 20_i32;
                    let available_width =
                        monitor_size.width.saturating_sub(window_size.width) as i32;
                    let x = monitor_position.x + (available_width - margin).max(0);
                    let y = monitor_position.y + margin;
                    window.set_position(PhysicalPosition::new(x, y))?;
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            comment_connect,
            comment_disconnect,
            comment_is_connected,
            edge_tts::synthesize_edge_tts,
            fish_key::fish_key_status,
            fish_key::set_fish_key,
            fish_tts::synthesize_fish_tts
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application");

    app.run(move |_app_handle, _event| match &_event {
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::CloseRequested { .. },
            ..
        } if label == "main" => {
            _app_handle.exit(0);
        }
        RunEvent::ExitRequested { .. } => {
            let app_state = _app_handle.state::<AppState>();
            tauri::async_runtime::block_on(async {
                let mut conn_state = app_state.lock().await;
                if let Some(handle) = conn_state.handle.take() {
                    handle.abort();
                    println!("Connection task aborted");
                }
            });
        }
        _ => (),
    });
}
