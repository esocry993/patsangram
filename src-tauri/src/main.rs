#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod alerts;
mod archive;
mod auth;
mod cover;
#[cfg(desktop)]
mod desktop;
#[cfg(mobile)]
#[path = "phone.rs"]
mod desktop;
mod dialogs;
mod dispatcher;
mod downloads;
mod export;
mod media;
mod messages;
#[cfg(desktop)]
mod pay;
mod releases;
mod search;
mod session;
mod telegram;
#[cfg(desktop)]
mod update;
mod web;
use dispatcher::Service;
use tauri::Manager;

#[tauri::command]
async fn snapshot(
    service: tauri::State<'_, Service>,
    after: Option<u64>,
) -> Result<auth::View, ()> {
    let mut receiver = service.view.clone();
    let result = receiver
        .wait_for(|v| Some(v.revision) != after)
        .await
        .map_err(|_| ())?
        .clone();
    Ok(result)
}

#[tauri::command]
async fn inbox(
    service: tauri::State<'_, Service>,
    after: Option<u64>,
) -> Result<messages::Inbox, ()> {
    let mut receiver = service.inbox.clone();
    let result = receiver
        .wait_for(|v| Some(v.revision) != after)
        .await
        .map_err(|_| ())?
        .clone();
    Ok(result)
}

#[tauri::command]
async fn messaging(
    service: tauri::State<'_, Service>,
    command: messages::Command,
) -> Result<(), &'static str> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    service
        .commands
        .try_send((command, tx))
        .map_err(|_| "busy")?;
    rx.await.map_err(|_| "closed")?
}

// Waits for the packets of the other side of a call.
#[tauri::command]
async fn signals(service: tauri::State<'_, Service>) -> Result<Vec<(i64, String)>, ()> {
    let mut receiver = service.signals.lock().await;
    let mut packets = vec![receiver.recv().await.ok_or(())?];
    while let Ok(next) = receiver.try_recv() {
        packets.push(next);
    }
    Ok(packets)
}

#[tauri::command]
fn submit(service: tauri::State<'_, Service>, action: auth::Action) -> Result<(), ()> {
    service.tx.try_send(action).map_err(|_| ())
}

// The phone version works with one screen, the computer with several windows and an icon.
macro_rules! commands {
    ($($own:tt)*) => {
        tauri::generate_handler![
            snapshot,
            submit,
            inbox,
            messaging,
            messages::actions::inspect,
            search::find_messages,
            downloads::save_attachment,
            downloads::save_picture,
            downloads::animation,
            archive::archive,
            media::avatar,
            media::paste_file,
            signals,
            releases::release,
            export::export_start,
            export::export_text,
            export::export_file,
            $($own)*
        ]
    };
}

// Whether there is an icon near the clock.
#[cfg(desktop)]
struct Tray(bool);

#[cfg(desktop)]
fn main() {
    if desktop::asked_to_exit() {
        return;
    }
    if !desktop::first_copy(update::again()) || update::at_start() {
        return;
    }
    tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol("rgmedia", downloads::stream)
        .setup(|app| {
            desktop::main_window(app.handle())?;
            let dir = app.path().app_local_data_dir()?;
            #[cfg(not(windows))]
            session::vault::home(&dir);
            desktop::listen_for_exit(app.handle().clone());
            let listener = alerts::setup(app.handle(), dir.clone());
            app.manage(Service::start(dir, Some(listener)));
            app.manage(export::Exports::default());
            // Without the icon there is no way back to a hidden window.
            app.manage(Tray(desktop::tray(app.handle()).is_ok()));
            Ok(())
        })
        .invoke_handler(commands![
            alerts::alerts,
            alerts::popups,
            alerts::place_popups,
            alerts::close_popups,
            alerts::sample_popup,
            alerts::chime,
            alerts::own_chime,
            alerts::rest,
            alerts::front,
            media::choose_file,
            pay::card_token,
            pay::pay_page,
            update::update_ready,
            update::update,
            releases::fetch_release,
            desktop::summon,
            desktop::viewer,
            desktop::close_viewer,
            desktop::expand_viewer,
            desktop::drag_viewer,
            desktop::dock_viewer,
            desktop::frame,
            desktop::wallpaper
        ])
        .on_window_event(|window, event| {
            desktop::thrift(window, event);
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" && window.state::<Tray>().0 {
                    api.prevent_close();
                    // A second copy may have shown the window past the library, which then
                    // would think that there is nothing to hide.
                    let _ = window.show();
                    let _ = window.hide();
                }
            }
            // The photo window must not keep the application running.
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                window.app_handle().exit(0)
            }
        })
        .build(tauri::generate_context!())
        .expect("Tauri startup failed")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<Service>().close()
            }
        });
}

#[cfg(mobile)]
fn main() {
    use tauri::webview::{PermissionKind, PermissionResponse};
    tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol("rgmedia", downloads::stream)
        // iOS asks the user itself, the page does not ask a second time.
        .on_permission_request(|_, kind| match kind {
            PermissionKind::Camera | PermissionKind::Microphone => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        .setup(|app| {
            let dir = app.path().app_local_data_dir()?;
            desktop::stay_here(&dir);
            session::vault::home(&dir);
            app.manage(Service::start(dir, None));
            app.manage(export::Exports::default());
            desktop::main_window(app.handle())?;
            Ok(())
        })
        .invoke_handler(commands![
            awake,
            desktop::open_link,
            desktop::tap,
            desktop::status_bar,
            desktop::summon,
            desktop::wallpaper
        ])
        .build(tauri::generate_context!())
        .expect("Tauri startup failed")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<Service>().close()
            }
        });
}
// iOS stops the program soon after it has left the screen, and its connections die silently.
// Telegram is told when it goes and when it is back.
#[cfg(mobile)]
#[tauri::command]
fn awake(service: tauri::State<'_, Service>, on: bool) {
    let (tx, _) = tokio::sync::oneshot::channel();
    let _ = service
        .commands
        .try_send((messages::Command::Awake { on }, tx));
}
