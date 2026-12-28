<div align="center">

<img src="docs/images/icon.png" width="112" alt="">

# Поцанграмм

**Неофициальный клиент Telegram, в котором удалённые сообщения остаются на месте**

[Скачать для Windows](../../releases/latest) · [Поставить на iPhone](docs/IPHONE.md) · [Как пользоваться](docs/GUIDE.md) · [Где лежат данные](docs/PRIVACY.md) · [Участие](CONTRIBUTING.md)

![Удалённые сообщения остаются в чате](docs/images/chat.png)

</div>

Собеседник удалил сообщение, а у вас оно осталось: в пунктирной рамке и с красной корзиной, вместе с фото и голосовыми. Всё хранится только на вашем устройстве. Серверов у программы нет, телеметрии тоже.

## Что умеет

- **Удалённые и изменённые сообщения.** Текст, фото, голосовые, кружки и файлы остаются в чате. Удалённое, пока программа была закрыта, тоже отмечается.
- **Обычный Telegram.** Чаты, каналы, группы, папки, поиск, архив чатов, черновики, ответы, реакции, пересылка, закреплённые, опросы, истории, статистика каналов.
- **Несколько аккаунтов.** До десяти, переключаются без перезапуска. Уведомления приходят от всех, а чаты, настройки и ключи у каждого свои.
- **Стикеры, GIF и премиум-эмодзи.** Анимации, свои наборы, поиск на русском.
- **Голосовые, кружки, музыка.** Своя запись и свой плеер со скоростью и волной.
- **Личные звонки** с видео.
- **Подарки и звёзды.** Маркет, сведения о каждом подарке, фон профиля.
- **Боты.** Кнопки быстрого ответа, кнопки под сообщениями и меню команд.
- **Профили** с музыкой, историями, альбомами и QR-кодом.
- **Кастомизация.** Прозрачное стекло, четыре темы, цвет акцента, обои для всех чатов или для каждого.
- **Рисование на фото**, поворот и обрезка в просмотре и перед отправкой.
- **Лёгкость.** Rust, TDLib и системный WebView2 вместо встроенного браузера. Свёрнутое окно отдаёт память системе.

<table>
  <tr>
    <td><img src="docs/images/light.png" alt="Светлая тема"></td>
    <td><img src="docs/images/menu.png" alt="Меню сообщения с реакциями"></td>
  </tr>
  <tr>
    <td align="center">Светлая тема</td>
    <td align="center">Реакции и действия</td>
  </tr>
  <tr>
    <td><img src="docs/images/glass.png" alt="Прозрачное стекло поверх обоев и кнопки бота"></td>
    <td><img src="docs/images/profile.png" alt="Профиль с музыкой и историями"></td>
  </tr>
  <tr>
    <td align="center">Стекло, как на айфоне, и кнопки бота</td>
    <td align="center">Профиль с музыкой и историями</td>
  </tr>
  <tr>
    <td><img src="docs/images/accounts.png" alt="Несколько аккаунтов в меню"></td>
    <td><img src="docs/images/welcome.png" alt="Экран приветствия"></td>
  </tr>
  <tr>
    <td align="center">Несколько аккаунтов сразу</td>
    <td align="center">Первый запуск</td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/images/phone.png" width="560" alt="Ввод номера: страна, код и номер"></td>
  </tr>
  <tr>
    <td colspan="2" align="center">Вход: код набирается сам или страна выбирается из списка</td>
  </tr>
</table>

На снимках выдуманные люди и переписка.

## Установка на Windows

Нужна 64-битная Windows 11. На Windows 10 должно работать, но не проверялось.

1. Скачайте `Patsangram-Setup-…-x64.exe` из [последнего выпуска](../../releases/latest) и запустите. Права администратора не нужны.
2. Windows может предупредить о неизвестном издателе: установщик не подписан платным сертификатом. Нажмите «Подробнее» → «Выполнить в любом случае». Контрольные суммы лежат рядом, в `SHA256SUMS.txt`.
3. Получите свои **API ID** и **API hash** на [my.telegram.org](https://my.telegram.org) → API development tools. Это бесплатно, Telegram требует их от каждого стороннего клиента. Вводите их только в самой программе.
4. Введите номер телефона и код из Telegram или наведите телефон на QR-код.

Вместо установщика можно скачать `Patsangram-…-windows-x64.zip` и распаковать в любую папку.

О новой версии сообщит небольшая кнопка внизу списка чатов. Она покажет, что изменилось, и обновит программу.

## Установка на iPhone

<img src="docs/images/iphone-chat.png" width="230" align="right" alt="Удалённое сообщение на iPhone">

Та же программа с тем же видом и удобным управлением пальцами. Нужны iOS 18.4 и [AltStore](https://altstore.io): он ставит программы в обход App Store вашим обычным Apple ID.

1. Поставьте AltStore [по его инструкции](https://faq.altstore.io/altstore-classic/how-to-install-altstore-windows).
2. Добавьте в нём источник `altstore.json` из [последнего выпуска](../../releases/latest) или откройте файл `Patsangram-….ipa`.

О новой версии сообщит кнопка внизу списка чатов, установит её AltStore. С бесплатным Apple ID подпись нужно продлевать раз в 7 дней, а уведомлений при закрытой программе нет. Все шаги и ограничения: [docs/IPHONE.md](docs/IPHONE.md).

<br clear="right">

## Личные данные

Каждый начинает с чистой программы: ни в коде, ни в выпусках нет чужих переписок, сессий и ключей. Ваши данные лежат в `%LOCALAPPDATA%\dev.rustgram.desktop` и никуда, кроме серверов Telegram, не отправляются. Подробно о файлах, шифровании и удалении: [docs/PRIVACY.md](docs/PRIVACY.md).

Не публикуйте эту папку и не присылайте её в Issues.

## Чего нет

Секретных чатов, групповых звонков, мини-приложений и регистрации новых номеров. Режима призрака и отключения рекламы не будет: [правила Telegram API](https://core.telegram.org/api/terms) их запрещают. Одноразовые фото и защищённые чаты не сохраняются.

## Сборка

```sh
npm ci --ignore-scripts
npm run build
cargo build --release --locked --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

Инструменты, тесты, устройство проекта и свои настройки сборки описаны в [CONTRIBUTING.md](CONTRIBUTING.md) и [ARCHITECTURE.md](ARCHITECTURE.md). Выпуски собирает GitHub Actions из открытого кода.

## Лицензия

[GPL-3.0-or-later](LICENSE). Лицензии всех частей идут вместе с программой в `THIRD-PARTY-LICENSES.txt`, их же показывает «О программе».

«Поцанграмм» не связан с Telegram и не одобрен им. Программа использует [TDLib](https://github.com/tdlib/td) и рабочую сеть Telegram.

---

**In English.** Patsangram is an unofficial Telegram client for Windows and iPhone built with Tauri, Rust, TDLib and React. It keeps messages that the other side has deleted, only on your own device. The interface is in Russian. You need your own API ID from [my.telegram.org](https://my.telegram.org). Not affiliated with Telegram.
