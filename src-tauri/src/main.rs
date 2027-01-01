#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod accounts;
mod alerts;
mod archive;
mod auth;
mod cover;
mod desktop;
mod dialogs;
mod dispatcher;
mod downloads;
mod emoji;
mod export;
mod film;
mod ghost;
mod guard;
mod handed;
#[cfg(windows)]
mod icon;
mod media;
mod messages;
mod pay;
mod releases;
mod rich;
mod search;
mod seat;
mod session;
mod tally;
mod telegram;
#[cfg(windows)]
mod traymenu;
mod update;
mod web;
mod words;
use accounts::{Hub, Mine};
use tauri::Manager;

#[tauri::command]
async fn snapshot(service: Mine, after: Option<u64>) -> Result<auth::View, ()> {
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
    window: tauri::WebviewWindow,
    service: Mine,
    after: Option<u64>,
    ticket: u64,
) -> Result<messages::Inbox, ()> {
    guard::received(&window, ticket, after);
    let mut receiver = service.inbox.clone();
    let result = receiver
        .wait_for(|v| Some(v.revision) != after)
        .await
        .map_err(|_| ())?
        .clone();
    guard::snapshot(&window, ticket, result.revision, result.secret)?;
    Ok(result)
}

// NewChat only needs the target for its photo. It is not another inbox reader.
#[tauri::command]
fn active_chat(service: Mine) -> i64 {
    service.inbox.borrow().active
}

#[tauri::command]
async fn messaging(service: Mine, command: messages::Command) -> Result<(), &'static str> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    service
        .commands
        .try_send((command, tx))
        .map_err(|_| "busy")?;
    telegram::nudge();
    rx.await.map_err(|_| "closed")?
}

// Waits for the packets of the other side of a call.
#[tauri::command]
async fn signals(service: Mine) -> Result<Vec<(i64, String)>, ()> {
    let mut receiver = service.signals.lock().await;
    let mut packets = vec![receiver.recv().await.ok_or(())?];
    while let Ok(next) = receiver.try_recv() {
        packets.push(next);
    }
    Ok(packets)
}

#[tauri::command]
fn submit(service: Mine, action: auth::Action) -> Result<(), ()> {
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
    // WebView2 merges disabled features with Wry's own options. All windows
    // sharing the profile need identical arguments. Leave any host override
    // intact and never change the Windows pointer setting or visibility count.
    // Without the last one the first call of the day stops the window for six seconds while a
    // game is running: Windows asks the graphics card about every kind of video it can make.
    #[cfg(windows)]
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--disable-features=HideCursorWhileTyping --disable-accelerated-video-encode",
        );
    }
    let mut context = tauri::generate_context!();
    emoji::Pages::over(&mut context);
    tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol("rgmedia", downloads::stream)
        .setup(|app| {
            let dir = desktop::profile(app.handle())?;
            words::start(&dir);
            tally::start(app.handle(), &dir);
            emoji::start(app.handle(), &dir);
            desktop::main_window(app.handle())?;
            desktop::listen_for_exit(app.handle().clone());
            let listener = alerts::setup(app.handle());
            app.manage(Hub::start(dir, Some(listener)));
            app.manage(export::Exports::default());
            // Without the icon there is no way back to a hidden window.
            app.manage(Tray(desktop::tray(app.handle()).is_ok()));
            #[cfg(windows)]
            icon::watch(app.handle(), app.state::<Hub>().roster.clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            accounts::roster,
            accounts::account_switch,
            accounts::account_add,
            accounts::account_drop,
            accounts::account_leave,
            accounts::account_arrange,
            snapshot,
            submit,
            inbox,
            active_chat,
            guard::watch,
            guard::picture_shown,
            guard::unveil,
            messaging,
            messages::actions::inspect,
            messages::rooms::room_piece,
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
            handed::paste_file,
            handed::take_file,
            media::staged_photo,
            signals,
            pay::card_token,
            pay::pay_page,
            words::speak,
            emoji::emoji,
            update::update_ready,
            update::update,
            releases::release,
            releases::fetch_release,
            desktop::summon,
            desktop::viewer,
            desktop::ready_viewer,
            desktop::viewer_album,
            desktop::close_viewer,
            desktop::expand_viewer,
            desktop::drag_viewer,
            desktop::dock_viewer,
            desktop::frame,
            desktop::whole,
            desktop::wallpaper,
            #[cfg(windows)]
            traymenu::tray_look,
            ghost::ghost,
            tally::tally,
            export::export_start,
            export::export_text,
            export::export_file
        ])
        .on_window_event(|window, event| {
            desktop::thrift(window, event);
            seat::follow(window, event);
            #[cfg(windows)]
            icon::follow(window, event);
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" && window.state::<Tray>().0 {
                    api.prevent_close();
                    // A second copy may have shown the window past the library, which then
                    // would think that there is nothing to hide.
                    let _ = window.show();
                    let _ = window.hide();
                    #[cfg(windows)]
                    icon::hidden();
                }
            }
            if let ("viewer", tauri::WindowEvent::CloseRequested { api, .. }) =
                (window.label(), event)
            {
                api.prevent_close();
                desktop::viewer_closes(window)
            }
            if matches!(event, tauri::WindowEvent::Destroyed) {
                guard::forget(window.label())
            }
            // The photo window must not keep the application running.
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                window.app_handle().exit(0)
            }
        })
        .build(context)
        .expect("Tauri startup failed")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                seat::keep();
                app.state::<Hub>().close()
            }
        });
}
