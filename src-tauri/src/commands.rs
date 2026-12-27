use tauri::AppHandle;

use crate::{connection::SocketClient, AppState, ConnectionState};

impl ConnectionState {
    // A cancelled task must not publish status for a subsequent connection.
    fn is_current_task(&self) -> bool {
        self.handle
            .as_ref()
            .is_some_and(|handle| handle.id() == tokio::task::id())
    }
}

#[tauri::command]
pub async fn comment_connect(
    host: String,
    port: u16,
    uid: u64,
    room: u32,
    token: String,
    app_handle: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<String, String> {
    let mut conn_state = state.lock().await;
    if let Some(handle) = &conn_state.handle {
        if !handle.is_finished() {
            return Err("Already connected".to_string());
        }
    }
    let session = state.inner().clone();
    conn_state.authenticated = false;
    conn_state.handle = Some(tokio::spawn(async move {
        let client = SocketClient::new(app_handle);
        let result = match SocketClient::connect(host, port, uid, room, token).await {
            Ok(socket) => {
                {
                    let mut current = session.lock().await;
                    if !current.is_current_task() {
                        return;
                    }
                    current.authenticated = true;
                    client.emit_status(true);
                }
                client.receive(socket).await
            }
            Err(error) => Err(error),
        };
        let mut current = session.lock().await;
        if !current.is_current_task() {
            return;
        }
        current.handle = None;
        current.authenticated = false;
        if let Err(error) = result {
            client.emit_error(error);
        }
        client.emit_status(false);
    }));

    Ok("Connecting...".to_string())
}

#[tauri::command]
pub async fn comment_disconnect(
    app_handle: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<String, String> {
    let mut conn_state = state.lock().await;

    if let Some(handle) = conn_state.handle.take() {
        handle.abort();
        conn_state.authenticated = false;
        SocketClient::new(app_handle).emit_status(false);
    }
    Ok("Disconnected".to_string())
}

#[tauri::command]
pub async fn comment_is_connected(state: tauri::State<'_, AppState>) -> Result<bool, String> {
    let conn_state = state.lock().await;

    Ok(conn_state.authenticated && conn_state.handle.as_ref().is_some_and(|h| !h.is_finished()))
}
