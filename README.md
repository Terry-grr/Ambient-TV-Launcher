# Ambient TV Launcher

A calm, minimalist Android TV / Google TV home screen built around uninterrupted artwork, weather awareness, and fluid remote-first navigation.

> [!IMPORTANT]
> **Beta Software · Hobby Project**: Ambient TV Launcher is an independent personal hobby project currently in **beta**. Features, layouts, and D-pad behaviors are actively evolving, and some hardware/OEM-specific features (such as TV input switching, Bluetooth status, or launcher overrides) may behave differently across Android TV / Google TV devices. Use at your own discretion and please back up or keep your stock launcher available via ADB when testing.

> [!NOTE]
> Public APK releases and synchronized GPL-3.0 source code are published together to this repository starting from secondary releases (`v0.1.0+`).

---

## Features

- **Ferrofluid Liquid-Glass UI**: Centered 5-slot `16:9` radiused app dock with border-only selection aura animations (`subtle`, `balanced`, `vivid`), translucent backdrop scrim controls, optional 12h/24h clock, and a 4-hour weather summary with severe-weather alerts.
- **Ambient Mode (`D-pad Up`)**: Full-bleed artwork canvas with smooth overlapping cross-dissolves. All controls (title, QR attribution card, navigation arrows, and chevron) fade cleanly out after 10 seconds; press **Up** or tap to reveal, **Left/Right** to cycle wallpapers, and **OK** to inspect the artwork source.
- **Weather-Synced Background Albums**: 250+ curated widescreen wallpapers across 11 categories (Nature, Landscape, Seascapes, Animals, Space, Satellite, Classical Paintings, Abstract & Modern, Ink & Minimalist, Architecture, Geometric), plus local device photo/folder albums (including QR phone upload) and custom `https://` image URLs, with multi-tag weather filtering.
- **All Apps Drawer & Long-Press Management (`D-pad Down`)**: Full installed app grid with long-press menu, D-pad reordering, System App Info, cache clearing, and restore defaults.
- **Quick Settings & System Settings (`D-pad Left`)**: Quick toggles for TV inputs, Bluetooth, display aura/scrim, albums, weather, and a **Full Settings** shortcut that launches Android TV System Settings (`com.android.tv.settings` with standard Android Settings fallback).
- **In-App Update Checker**: Check this repository's latest GitHub Release directly inside **Main Settings → GitHub**.

---

## ADB Installation Guide (Default Home Launcher)

1. Download the latest `.apk` file from the **Releases** page on this repository (referred to below as `app-release.apk`).
2. Enable **Developer options → USB debugging / Wireless debugging** (or **Install unknown apps** for your file manager) on your Android TV / Google TV device.
3. Follow the steps below from a computer on the same Wi-Fi network.

> [!CAUTION]
> Always install and verify **Ambient TV Launcher** (`com.ambient.tvlauncher`) and set it as the default `HOME` activity **before** disabling the stock launcher. Never use `pm uninstall`—`pm disable-user --user 0` keeps system packages intact for instant recovery.

### 1. Connect to the TV via ADB

```bash
adb connect <TV_IP>:<PORT>
```

### 2. Verify the Device Connection

Confirm your TV shows up as `device` (not `offline` or `unauthorized`; accept the debugging prompt on your TV screen if shown):

```bash
adb devices
```

### 3. Install the Ambient TV Launcher APK

```bash
adb install app-release.apk
```

*(If upgrading an existing install with matching signing keys, use `adb install -r app-release.apk`. If switching between a Debug APK and a Signed Release APK, run `adb uninstall com.ambient.tvlauncher` first because Android requires matching signing keys for in-place upgrades.)*

### 4. Check Available Home Launchers

List all installed `HOME` launcher components and note your device's stock launcher package name (for example `com.google.android.apps.tv.launcherx` on Google TV or `com.google.android.tvlauncher` on classic Android TV) to use as `<STOCK_LAUNCHER_PACKAGE>`:

```bash
adb shell cmd package query-activities --components -a android.intent.action.MAIN -c android.intent.category.HOME
```

### 5. Set Ambient TV Launcher as Home (Must Be Done First)

```bash
adb shell cmd package set-home-activity com.ambient.tvlauncher/.MainActivity
```

### 6. Disable the Stock Launcher (Reversible)

Replace `<STOCK_LAUNCHER_PACKAGE>` with the stock launcher package identified in Step 4:

```bash
adb shell pm disable-user --user 0 <STOCK_LAUNCHER_PACKAGE>
```

### 7. Disable Setup Wizard (Prevents Bootloops)

On Google TV devices, disabling the stock launcher without disabling `setupwraith` can trigger setup/home-loop issues on boot:

```bash
adb shell pm disable-user --user 0 com.google.android.tungsten.setupwraith
```

### 8. Reboot the TV

```bash
adb reboot
```

After rebooting, the TV will boot directly into **Ambient TV Launcher**, and pressing the **Home** button on your physical remote will return to it. *(Note: Some TV OEMs re-enable the stock launcher automatically after major Android system OTAs; if that happens, simply re-run Steps 5–8.)*

---

## Recovery / Panic Button (Revert to Stock Launcher)

> [!WARNING]
> **EMERGENCY RECOVERY — TV FREEZE, BLACK SCREEN, OR BOOTLOOP**
> If your TV freezes, fails to load the home screen, or bootloops after changing the default launcher, reconnect from your computer over ADB (wait ~30–60 seconds during boot for network/USB ADB to initialize) and run the commands below to immediately restore the stock launcher:

```bash
# Reconnect if using wireless ADB
adb connect <TV_IP>:<PORT>

# 1. Re-enable the stock launcher
adb shell pm enable <STOCK_LAUNCHER_PACKAGE>

# 2. Re-enable Google TV Setup Wizard
adb shell pm enable com.google.android.tungsten.setupwraith

# 3. Restore default HOME activity and reboot (if needed)
adb shell cmd package set-home-activity <STOCK_LAUNCHER_PACKAGE>/.HomeActivity
adb reboot
```

Common `<STOCK_LAUNCHER_PACKAGE>` values:
- **Google TV**: `com.google.android.apps.tv.launcherx`
- **Classic Android TV**: `com.google.android.tvlauncher`

*(If `set-home-activity` complains about the activity class name on older Leanback builds, re-run `adb shell cmd package query-activities --components -a android.intent.action.MAIN -c android.intent.category.HOME` to inspect the exact component name, then reboot.)*

---

## Weather & Warning Sources

Ambient TV Launcher separates forecasts from severe weather warnings so forecasts work worldwide while official advisories reflect real meteorological alerts where available.

### Forecasts & Location

- **Weather Forecasts & City Search**: Powered by [Open-Meteo](https://open-meteo.com/) (keyless Celsius current conditions, 24-hour hourly slices, 7-day daily forecasts, and manual city search).
- **Approximate Device Location**: When Auto Location (GPS) is enabled, city names are looked up via [BigDataCloud](https://www.bigdatacloud.com/), with coarse IP-level fallback via [GeoJS](https://www.geojs.io/) / [ipwho.is](https://ipwho.is/) when GPS is unavailable.

### Regional Official Weather Warnings

| Region | Official Source | How It Matches Your Area |
|---|---|---|
| **New Zealand** | [MetService New Zealand](https://www.metservice.com/) (`alerts.metservice.com/cap/rss`) | Official CAP 1.2 Warnings & Watches matched to your coordinates and coastal boundary |
| **United States** | [NOAA / National Weather Service](https://www.weather.gov/) (`api.weather.gov`) | Official NWS point-based active weather alerts |
| **Australia** | [Bureau of Meteorology](http://www.bom.gov.au/) via [WMO SWIC](https://severeweather.wmo.int/) | Official CAP 1.2 RSS alerts matched by polygon, circle radius, or area name |
| **Canada** | [Alert Ready / NAADS](https://www.alertready.ca/) (`rss.naad-adna.pelmorex.com`) | Official Atom + GeoRSS + CAP 1.2 weather warnings matched to your area |
| **Europe (30+ countries)** | [MeteoAlarm](https://meteoalarm.org/) (`feeds.meteoalarm.org`) | Country-scoped Atom + CAP 1.2 feeds matched by geometry or region name |
| **Other Countries** | Custom CAP Feed or Open-Meteo fallback | Add your local CAP feed in Settings (see below); otherwise uses extreme forecast thresholds |

### Using Warnings in Other Regions (No Code Required)

If you live outside the preconfigured countries above—or prefer a specific regional/state feed—you can add your own official feed directly inside the app:

1. Find an official `https://` **CAP RSS 2.0** or **Atom** feed for your country or region—for example from the **[WMO Severe Weather Information Centre](https://severeweather.wmo.int/)** (`https://severeweather.wmo.int/v2/cap-alerts/<feed-id>/rss.xml`) or your national weather agency.
2. Open **Settings → Weather → Regional CAP Warning Feed (Optional)**.
3. Paste the `https://` feed URL and select **Save Feed** to verify and activate live warnings for your location.

### Adding a New Built-In Region (Contributors)

If you are building from source and want to contribute native support for another country or agency:

1. **Region Detection**: Add a bounding-box or country/timezone matcher in `src/services/weatherService.ts`.
2. **Feed Adapter**: Pass any standard OASIS CAP 1.2 RSS/Atom endpoint into `fetchCapFeedAlerts` (it already parses `<polygon>`, `<circle>`, `<georss:polygon>`, `<areaDesc>`, severity levels, and Red/Orange/Yellow colour codes).
3. **Device & Preview Fetching**: On Android TV, `CapacitorHttp` fetches CAP feeds directly on-device without CORS proxies; in web preview, `vite.config.ts` validates requests through the SSRF-guarded `/api/cap-proxy`.

---

## Privacy & Network Disclosures

- **Zero Telemetry & Zero Ads**: Ambient TV Launcher contains no analytics SDKs, ad trackers, user accounts, or background telemetry.
- **On-Device Storage**: Settings, custom CAP feed URLs, weather tag overrides, and custom wallpaper URLs are stored locally on your device. Local album photos stay strictly on-device in IndexedDB (`android:allowBackup="false"` prevents cloud backup export).
- **Approximate Weather Location**: When Weather is enabled in GPS mode, the launcher requests coarse city-level location (`ACCESS_COARSE_LOCATION`) and rounds latitude/longitude to 2 decimal places (`~1.1 km`) before querying [Open-Meteo](https://open-meteo.com/), [BigDataCloud](https://www.bigdatacloud.com/), and the matching regional CAP warning feed. You can also disable Weather or switch to a manual city at any time.
- **External Wallpaper & Update Requests**: Loading curated open-access images or tapping **Refresh Catalog** connects directly to NASA Images, Cleveland Museum of Art Open Access, and Wikimedia Commons with `referrerPolicy="no-referrer"`. Checking for updates in Settings queries the public GitHub Releases API only when requested.

---

## Legal Notices & Disclaimers

- **License (GNU GPL-3.0-or-later)**: This software is free open-source software licensed under the **GNU General Public License v3.0 or later** ([LICENSE](./LICENSE)). You may run, study, share, and modify it under the terms of the GPLv3.
- **No Warranty**: In accordance with Sections 15 and 16 of the GNU GPLv3, this software and compiled APKs are provided **"AS IS"** without warranty of any kind, express or implied.
- **ADB & Device Modification Risk**: Disabling system packages via ADB is performed at your own risk. Always verify `com.ambient.tvlauncher` is installed and functional before disabling your stock launcher, and keep USB/Wireless Debugging credentials secure on trusted home networks only.
- **Third-Party Trademarks**: Preset app titles, descriptions, and Android package names (such as YouTube, Netflix, Plex, Spotify, Twitch, Prime Video, Disney+, Apple TV, Jellyfin, Kodi, Stremio, Steam Link, VLC) are trademarks of their respective owners. Ambient TV Launcher is an independent project with no affiliation or endorsement from any third-party brand or device manufacturer.
- **Artwork & Media Attribution**: Curated wallpapers bundle original generated artwork alongside public-domain / CC0 works from the Cleveland Museum of Art Open Access initiative, NASA public-domain imagery, and Wikimedia Commons open media archives. Individual titles, creator credits, and source QR links are displayed in Ambient Mode.
