#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod alerts;
mod archive;
mod auth;
mod cover;
mod desktop;
mod dialogs;
mod dispatcher;
mod downloads;
mod export;
mod media;
mod messages;
mod pay;
mod releases;
mod search;
mod session;
mod telegram;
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

// Whether there is an icon near the clock.
struct Tray(bool);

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
            desktop::listen_for_exit(app.handle().clone());
            let listener = alerts::setup(app.handle(), dir.clone());
            app.manage(Service::start(dir, Some(listener)));
            app.manage(export::Exports::default());
            // Without the icon there is no way back to a hidden window.
            app.manage(Tray(desktop::tray(app.handle()).is_ok()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            snapshot,
            submit,
            inbox,
            messaging,
            messages::actions::inspect,
            search::find_messages,
            downloads::save_attachment,
            downloads::save_picture,
            downloads::animation,
            alerts::alerts,
            alerts::popups,
            alerts::place_popups,
            alerts::close_popups,
            alerts::sample_popup,
            alerts::chime,
            alerts::own_chime,
            alerts::rest,
            alerts::front,
            archive::archive,
            media::choose_file,
            media::avatar,
            media::paste_file,
            signals,
            pay::card_token,
            pay::pay_page,
            update::update_ready,
            update::update,
            releases::release,
            releases::fetch_release,
            desktop::summon,
            desktop::viewer,
            desktop::close_viewer,
            desktop::expand_viewer,
            desktop::drag_viewer,
            desktop::dock_viewer,
            desktop::frame,
            desktop::wallpaper,
            export::export_start,
            export::export_text,
            export::export_file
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
