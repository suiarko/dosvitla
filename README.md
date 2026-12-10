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

> **Примітка для macOS:** якщо система блокує запуск непідписаного додатку, натисніть правою кнопкою на `DoSvitla.app` → **Відкрити** (або дозвольте запуск у *Системні параметри → Приватність і безпека*).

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

## Development
```bash
npm install
npm run dev
```
