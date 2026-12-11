# ДоСвітла (DoSvitla)

Легкий десктопний віджет для macOS та Windows, який відстежує графіки відключень електроенергії ДТЕК і завчасно попереджає про зміни.

## Можливості
- **Одноразове налаштування:** вкажіть регіон та адресу один раз — віджет автоматично перевіряє оновлення у фоні.
- **Статус завжди перед очима:** компактне вікно з режимом «Поверх усіх вікон» (*Always on Top*) та таймер у Menu Bar / System Tray.
- **24-годинна шкала:** наочний графік на поточну добу з часом наступного відключення або орієнтовного ввімкнення.
- **Аварійний режим:** окреме попередження, якщо графіки тимчасово не діють через аварію чи екстрені відключення, із зазначенням причини та часу відновлення.
- **Push-сповіщення:** нативні сповіщення ОС за 30 та 10 хвилин до відключення без дублювання.
- **Робота офлайн:** якщо зник інтернет або сайт ДТЕК не відповідає, віджет показує останній кешований графік із часом оновлення.
- **Оновлення додатку:** автоматичний або ручний режим перевірки оновлень через GitHub Releases.

## Встановлення
Завантажте актуальний інсталятор для вашої ОС на сторінці [Releases](../../releases).

На macOS також можна встановити й оновлювати через Homebrew:
```bash
brew install --cask https://raw.githubusercontent.com/suiarko/dosvitla/main/Casks/dosvitla.rb
```

> **Примітка для macOS:** якщо система блокує запуск непідписаного додатку, натисніть правою кнопкою на `DoSvitla.app` → **Відкрити** (або дозвольте запуск у *Системні параметри → Приватність і безпека*).

## Застереження та точність даних
- **Не секунда в секунду:** застосунок відображає планові та аварійні графіки з публічних сайтів ДТЕК і **не гарантує точного часу ввімкнення або відключення секунда в секунду**. На практиці фактичне перемикання живлення зазвичай відбувається з відхиленням (раніше або пізніше зазначеного в графіку часу), а ситуація в енергомережі може змінюватися позапланово.
- **Інформаційний орієнтир:** використовуйте «ДоСвітла» як зручний щоденний орієнтир для планування роботи й побуту. Не покладайтеся виключно на таймер віджета для захисту чутливого обладнання чи безперервних процесів — для цього використовуйте ДБЖ (UPS) та резервне живлення.
- **Відповідальність:** застосунок надається «як є» (*as is*); розробник не несе відповідальності за можливі розбіжності фактичних відключень із даними постачальника або за наслідки раптового зникнення електроенергії.

## Джерела даних, покриття (v1.0) та приватність
- **Звідки беруться дані:** ми отримуємо графіки з офіційних публічних сайтів **ДТЕК** та компаній, які забезпечують електроенергією відповідні регіони.
- **Покриття на момент релізу v1.0:** зараз застосунок підтримує дані не по всій Україні, а лише для таких міст і областей: **Київ, Київська область, Дніпро, Дніпропетровська область, Одеса, Одеська область, Донецьк та Донецька область**.
- **Як обробляються дані:**
  - У **десктопному додатку** запит до публічної сторінки оператора виконується безпосередньо з вашого комп'ютера; отриманий графік кешується локально для роботи таймера, шкали та сповіщень.
  - У **Chrome-розширенні** клієнт завантажує знеособлені регіональні JSON-графіки за номером черги та оновлює їх у фоні.
- **Безпека та персональні дані (адреси):** поштова адреса (місто, вулиця, номер будинку) є персональними даними, тому ми ставимося до неї максимально обережно:
  - Ми **не ведемо бази користувачів** і **не зберігаємо ваші адреси на власних серверах**.
  - Введена адреса зберігається **лише локально на вашому пристрої** — у локальному файлі налаштувань десктопного додатку або в локальному сховищі вашого браузера (`chrome.storage.local`).
  - Під час автопошуку черги адреса використовується **лише одноразово** в момент запиту до сервісу оператора, щоб визначити номер черги (наприклад, `3.1`). Усі подальші оновлення графіка виконуються виключно за регіоном та номером черги. Ви також можете не вводити адресу взагалі й обрати чергу вручну.

## Запуск для розробки
```bash
npm install
npm run dev
```

---

# DoSvitla

A lightweight desktop widget for macOS and Windows that monitors DTEK power outage schedules (Ukraine) and sends native push notifications ahead of changes.

## Features
- **One-Time Setup:** enter your region and address once; the widget polls for updates in the background.
- **Always Visible:** compact window with an *Always on Top* toggle and a live status timer in the Menu Bar / System Tray.
- **24-Hour Timeline:** clear daily overview with a countdown to the next outage or estimated power restoration.
- **Emergency Mode:** highlights unscheduled or emergency outages with the official reason and estimated restoration time when available.
- **Native Notifications:** OS push alerts 30 and 10 minutes before scheduled outages, with deduplication.
- **Offline Fallback:** displays the last cached schedule with a timestamp if the connection drops or the DTEK site is unreachable.
- **App Updates:** supports both automatic and manual update checks via GitHub Releases.

## Installation
Download the latest installer for macOS or Windows from the [Releases](../../releases) page.

> **macOS note:** if Gatekeeper blocks an unsigned build, right-click `DoSvitla.app` → **Open** (or allow it under *System Settings → Privacy & Security*).

## Disclaimer & Schedule Accuracy
- **Not second-accurate:** DoSvitla displays scheduled and emergency outage data from public DTEK websites and **cannot guarantee exact power-off or restoration times to the second** (or exact minute). In real life, grid switching typically happens with a delay or offset relative to the published schedule, and unscheduled emergency outages may occur at any time.
- **Informational use only:** treat the widget and its countdown as a convenient planning aid rather than a precision trigger for sensitive hardware or critical workloads — always use a UPS or backup power where sudden power loss is unacceptable.
- **No warranty:** the application is provided *"as is"*; the developer is not liable for discrepancies between published utility schedules and actual grid switching, nor for any damages caused by unexpected outages.

## Data Sources, v1.0 Coverage & Privacy
- **Data sources:** schedules are fetched from the public websites of **DTEK** and the regional power distribution companies serving the supported areas.
- **Coverage at v1.0 release:** the app does not yet cover all regions of Ukraine; at v1.0 it supports **Kyiv, Kyiv Oblast, Dnipro, Dnipropetrovsk Oblast, Odesa, Odesa Oblast, Donetsk, and Donetsk Oblast**.
- **How data is processed:**
  - The **Desktop widget** fetches public schedule pages directly from your computer and caches the parsed schedule locally for timers and notifications.
  - The **Chrome extension** fetches anonymized regional schedule JSON files by queue number and refreshes them in the background.
- **Security & Personal Data (Addresses):** street addresses are personal data, so DoSvitla minimizes their handling:
  - We **do not maintain user accounts or store your address on our servers**.
  - Your entered address is stored **strictly locally on your device** (in the desktop app's local config or `chrome.storage.local` in your browser).
  - When auto-detecting your queue, the address is sent **only once** at lookup time to query the utility's public endpoint for your queue number (e.g. `3.1`). All subsequent schedule updates use only your region and queue number. You can also skip entering an address and select your queue manually.

## Development
```bash
npm install
npm run dev
```
