<div align="center">

<img src="web/static/icon.svg" alt="Lumen Logo" width="72" />

# Lumen

**Personal & family self-hosted photo and video gallery**

[![Status](https://img.shields.io/badge/Status-In_Development-orange?style=for-the-badge)](.)
[![Based on](https://img.shields.io/badge/Based_on-Immich-4250af?style=for-the-badge)](https://github.com/immich-app/immich)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue?style=for-the-badge)](LICENSE)

**English** | [Українська](README.uk.md)

</div>

---

**Lumen** is a customized self-hosted fork of [Immich](https://github.com/immich-app/immich), tailored for personal and family use with custom design and features.

## Project Status

- [x] Initial fork based on [`immich-app/immich@91d4ccc`](https://github.com/immich-app/immich/commit/91d4ccc)
- [ ] Custom design & UI updates
- [ ] Custom features & adjustments
- [ ] Deployment to home server

## Design

- Custom **Lumen** SVG logo, favicon, loading stencil, and browser tab branding across the web UI (Immich purchase banner removed).
- Two switchable UI modes (**Studio** & **Cinema**, `Alt+M`) with optional luminous shutter transition animation (configurable in App Settings):
  - **Studio:** Graphite + emerald accent palette, collapsible left sidebar, and right-hand **Photo Inspector** panel (preview, EXIF, location, people, tags, quick Open/Original download).
  - **Cinema:** Pure OLED black canvas, auto-hiding header on scroll, overlay sidebar drawer, edge-aware Spotlight hover zoom with rounded corners, Ambilight color glow, transparent scrubber, and one-click **Slideshow**.
- Full-width search bars across the top navbar, Search, Albums, People, and Places pages.

## Features

- Dedicated **All** (`/all`), **Photos** (`/photos`), and **Videos** (`/videos`) tabs with live media-type filtering (logo navigates to `/all`).
- Full English & Ukrainian localization (`i18n/en.json`, `i18n/uk.json`) for all custom Lumen UI elements.
- Persistent navigation shell (`NavigationBar` + `UserSidebar`), hover preloading on sidebar links, and background cache prefetch for Albums & Places.
- Layout-independent `Ctrl+A` select-all in galleries (works on Ukrainian and English keyboard layouts).

## Local Development

The recommended way to develop locally with instant hot-reload in the browser is via Docker Compose:

```bash
cp docker/example.env docker/.env
docker compose -f docker/docker-compose.dev.yml up
```

Once started:
- **Web UI (hot-reload):** `http://localhost:3000`
- **API / Server:** `http://localhost:2283`

To stop:

```bash
docker compose -f docker/docker-compose.dev.yml down
# Optionally stop the Docker daemon (if autostart is disabled):
sudo systemctl stop docker
```

> [!TIP]
> For production deployment on the home server (**HP EliteDesk 800 G3 SFF**), use [`docker/docker-compose.lumen.yml`](docker/docker-compose.lumen.yml) — pre-configured with Intel QuickSync hardware transcoding and RAM limits tuned for 8 GB DDR4.

## Target Hardware

Planned self-hosted home server:
- **Machine:** HP EliteDesk 800 G3 SFF
- **CPU / GPU:** Intel Core i5-6500 (3.2 GHz) · Intel HD Graphics 630 (QuickSync hardware transcoding)
- **RAM:** 8 GB DDR4
- **Storage:** 240 GB SSD + additional drive bay(s) for media storage

## Credits & License

Lumen is based on [Immich](https://github.com/immich-app/immich) and distributed under the [AGPL-3.0](LICENSE) license.
