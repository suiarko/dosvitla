# Chrome Web Store Listing — ДоСвітла

**Last Updated:** 2026-12-10  
**Version:** 0.3.2  
**Package directory:** `dist-extension/` (zip contents of `dist-extension/` only — excludes `.git/`, `node_modules/`, `CHROMEWEBSTORE.md`)

---

## Store Listing Metadata

- **Name:** ДоСвітла — Графік відключень світла
- **Short Name:** ДоСвітла
- **Summary (≤132 chars):** Таймер до вимкнення чи повернення світла на іконці браузера, 24-годинна шкала та сповіщення за 30 і 10 хвилин.
- **Category:** Productivity / Utilities
- **Language:** Ukrainian (uk)

### Detailed Description
ДоСвітла показує актуальний графік відключень електроенергії прямо на панелі браузера — без відкритих вкладок, реклами та зайвого візуального шуму.

**Основні можливості:**
- **Живий бейдж на іконці:** показує час до наступного вимкнення або орієнтовного повернення світла (`2:15`, `45м`) і кольоровий індикатор стану.
- **24-годинна шкала:** наочний розклад на всю добу в один клік по іконці.
- **7 регіонів України:** м. Київ (ДТЕК), Київська область, Дніпропетровська область (ДТЕК та ЦЕК), Одеська область, Львівська область (Львівобленерго), Івано-Франківська область (Прикарпаттяобленерго).
- **Автопошук черги за адресою** без виходу з розширення для Києва, Дніпропетровщини, Львова та Івано-Франківська (з миттєвим підтвердженням визначеної черги).
- **Сповіщення за 30 та 10 хвилин** до запланованого відключення й окреме попередження про аварійні відключення.
- **Світла, темна та автоматична тема** — комфортна робота ввечері та вдень.
- **Офлайн-кеш:** зберігає останній завантажений графік локально в браузері.

---

## Permissions Justification (for Chrome Web Store Review)

| Permission | Justification |
| --- | --- |
| `storage` | Stores the user's selected region, queue, theme preference, notification toggle, and cached daily schedule locally on the device so settings persist across browser restarts. |
| `alarms` | Periodically refreshes the outage schedule every 10 minutes and updates the countdown badge on the toolbar icon every minute while the browser is open. |
| `notifications` | Displays desktop browser notifications 30 minutes and 10 minutes before a scheduled power outage and alerts the user if emergency shutdowns are announced. |

### Host Permissions Justification

| Host | Justification |
| --- | --- |
| `https://api.dosvitla.app/*` | Fetches normalized regional power outage schedule JSON and resolves YASNO street addresses to queue numbers. |
| `https://app.yasno.ua/*` | Official YASNO public outage API fallback for Kyiv and Dnipropetrovsk regions when the CDN cache is unavailable. |
| `https://raw.githubusercontent.com/*` | Fallback mirror for Kyiv Region and Odesa regional queue schedules when the CDN cache is unavailable. |
| `https://api.loe.lviv.ua/*` | Official Lvivoblenergo public schedule API fallback for Lviv region. |
| `https://power-api.loe.lviv.ua/*` | Official Lvivoblenergo public address directory API used to automatically resolve a user's street and building to their outage queue number. |
| `https://be-svitlo.oe.if.ua/*` | Official Prykarpattiaoblenergo public schedule and address-lookup API fallback for Ivano-Frankivsk region. |

---

## Privacy & Data Use Disclosure

- **Does the extension collect personal data?** No.
- **Does it track browsing history or read webpage content?** No. The extension has no content scripts and does not request `tabs` or `<all_urls>`.
- **Where is configuration stored?** Exclusively locally in `chrome.storage.local`. When a user searches their address for Kyiv or Dnipropetrovsk, only that address query is sent to resolve the outage queue number; it is never stored on any server.
- **Third-party analytics / ads:** None.

---

## Pre-Publish Checklist
- [x] `manifest_version: 3`
- [x] Real PNG icons at exact sizes (`16×16`, `32×32`, `48×48`, `128×128`)
- [x] Zero inline scripts / CSP compliant
- [x] Minimal permissions (`storage`, `alarms`, `notifications`)
- [ ] Publish Privacy Policy URL on `https://dosvitla.app/privacy`
- [ ] Capture 1280×800 store screenshots (light + dark popup + toolbar badge)
