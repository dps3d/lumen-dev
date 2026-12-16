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
- [x] Custom design, Studio/Cinema modes & mobile PWA navigation
- [x] Security audit & hardening (server, web, Docker)
- [ ] Deployment to home server

## Design

- Custom **Lumen** SVG logo, favicon, loading stencil, and browser tab branding across the web UI (Immich purchase banner removed).
- Two switchable UI modes (**Cinema** by default & **Studio**, `Alt+M`) with optional luminous shutter transition animation (configurable in App Settings):
  - **Cinema:** Pure OLED black canvas, auto-hiding header on scroll, overlay sidebar drawer, edge-aware Spotlight hover zoom with rounded corners, Ambilight color glow, transparent scrubber, and one-click **Slideshow**.
  - **Studio:** Graphite + emerald accent palette, collapsible left sidebar, and right-hand **Photo Inspector** panel (preview, EXIF, location, people, tags, quick Open/Original download, plus Favorite, Archive, Trash, and Restore actions).
- Mobile PWA bottom navigation bar (`MobileBottomNav`) for quick switching between All, Photos, Videos, Search, and Albums.
- Full-width search bars across the top navbar, Search, Albums, People, and Places pages.

## Features

- Dedicated **All** (`/all`), **Photos** (`/photos`), and **Videos** (`/videos`) tabs with live media-type filtering (logo navigates to `/all`).
- Full English & Ukrainian localization (`i18n/en.json`, `i18n/uk.json`) for all custom Lumen UI elements.
- Persistent navigation shell (`NavigationBar` + `UserSidebar`), hover preloading on sidebar links, and background cache prefetch for Albums & Places.
- Layout-independent `Ctrl+A` select-all in galleries (works on Ukrainian and English keyboard layouts).

## Security Hardening

- **Database backup restore protection:** blocks unsafe `psql` meta-commands (`\!`, `\i`, `\copy`, etc.) during restore and streams backup uploads to disk with a size limit instead of buffering in RAM.
- **Authentication & access control:** enforces password checks across all Shared Link routes with constant-time comparison, hides link passwords from visitor responses, requires verified `email_verified === true` for OAuth account linking, protects maintenance `detect-install`, and adds sliding-window rate limiting on login, 6-digit PIN, and shared-link auth.
- **Network & XSS defense:** blocks private/loopback SSRF targets on workflow webhooks and OAuth profile pictures, sanitizes `loginPageMessage` HTML on `/auth/login`, enables Helmet & CSP by default in production (`IMMICH_HELMET_FILE=true`), and clears `PhotoInspectorPanel` state & query cache on `SessionLocked` / `AuthLogout`.
- **Container & infrastructure hardening:** binds dev/prod internal ports to `127.0.0.1` by default, runs `docker-compose.lumen.yml` containers as non-root (`PUID`/`PGID`) with `no-new-privileges` and `cap_drop: NET_RAW`, supports `REDIS_PASSWORD` for Valkey, and uses cryptographically secure password generation in `install.sh`.

## Local Development

The recommended way to develop locally with instant hot-reload in the browser is via Docker Compose:

```bash
cp docker/example.env docker/.env
# Set strong DB_PASSWORD and REDIS_PASSWORD in docker/.env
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
> For production deployment on the home server (**HP EliteDesk 800 G3 SFF**), use [`docker/docker-compose.lumen.yml`](docker/docker-compose.lumen.yml) — pre-configured with Intel QuickSync hardware transcoding, non-root container hardening, Helmet/CSP, and RAM limits tuned for 8 GB DDR4. By default port `2283` binds to `127.0.0.1` for use behind a reverse proxy (set `IMMICH_BIND_IP=0.0.0.0` in `docker/.env` if exposing directly on LAN).

## Target Hardware

Planned self-hosted home server:
- **Machine:** HP EliteDesk 800 G3 SFF
- **CPU / GPU:** Intel Core i5-6500 (3.2 GHz) · Intel HD Graphics 630 (QuickSync hardware transcoding)
- **RAM:** 8 GB DDR4
- **Storage:** 240 GB SSD + additional drive bay(s) for media storage

## Credits & License

Lumen is based on [Immich](https://github.com/immich-app/immich) and distributed under the [AGPL-3.0](LICENSE) license.
