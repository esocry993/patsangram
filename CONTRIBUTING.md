# Участие в проекте

## Что понадобится

- Windows 10/11 x64, Node.js 24, Rust stable (`x86_64-pc-windows-gnu` и MinGW-w64, версия с MSVC не проверялась), WebView2.
- Или Linux: на нём собираются выпуски, там же работают почти все проверки.

```sh
git config core.hooksPath scripts/hooks   # проверка личных данных перед коммитом
npm ci --ignore-scripts
npm run build
npm test                                  # логика интерфейса и схема запросов к TDLib
npm run test:ui                           # сценарии в Edge на выдуманных данных
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run desktop                           # собрать и запустить
```

`build.cmd` на Windows делает всё это подряд и обновляет `Rustgram\Rustgram.exe`. Обычная вкладка браузера без подмены IPC не заработает, смотрите `tests/ui/mock.cjs`.

`cargo test live_history -- --ignored` открывает настоящий профиль. Запускайте его только на своём аккаунте и при закрытой программе.

Вход можно проверить на [тестовых серверах Telegram](https://core.telegram.org/api/auth#test-accounts) с выдуманным номером: `TELEGRAM_TEST_SERVER=1 TEST_API=<id>:<hash> cargo test entrance_on_the_test -- --ignored`. Программа, собранная с `TELEGRAM_TEST_SERVER=1`, тоже ходит только туда. Дайте ей другой `identifier` через `TAURI_CONFIG`, чтобы она не открыла ваш обычный профиль.

## Своя сборка

Папка `local` не попадает в Git и меняет только вашу сборку:

- `local/name.txt`: название программы;
- `local/emoji.ttf`: другой шрифт эмодзи;
- `local/private-words.txt`: по слову в строке, их не пропустит проверка личных данных. Впишите туда свои имена и названия чатов.

`scripts/release.sh` отказывается собирать выпуск, пока эта папка есть.

## Правила

- Никаких настоящих переписок, имён, номеров, баз и снимков своего аккаунта в коде, тестах и Issues. Данные для тестов придумывайте.
- Не ослабляйте CSP, проверку путей и ключей медиа, фильтры защищённых и исчезающих сообщений.
- [Правила Telegram API](https://core.telegram.org/api/terms) обязательны: без режима призрака, без отключения рекламы, без сохранения одноразового содержимого.
- Длины и смещения текста считаются в UTF-16, идентификаторы эмодзи передаются строкой.
- Интерфейс на русском, комментарии в коде на английском. Форматирование: `npx prettier --no-semi` и `cargo fmt`.

## Выпуск

1. Поднимите версию в `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` и `src-tauri/tauri.conf.json`.
2. Опишите изменения в `CHANGELOG.md` под заголовком с этим номером. Этот текст увидят в окне обновления.
3. Отправьте тег `v<номер>`. GitHub Actions проверит код и историю, соберёт программы и опубликует выпуск.

## Лицензия

Присылая изменения, вы соглашаетесь распространять их по GPL-3.0-or-later.
