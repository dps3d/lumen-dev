<div align="center">

<img src="web/static/icon.svg" alt="Lumen Logo" width="72" />

# Lumen

**Особиста та сімейна self-hosted фото- і відеогалерея**

[![Статус](https://img.shields.io/badge/Статус-В_розробці-orange?style=for-the-badge)](.)
[![Базується на](https://img.shields.io/badge/Базується_на-Immich-4250af?style=for-the-badge)](https://github.com/immich-app/immich)
[![Ліцензія: AGPL v3](https://img.shields.io/badge/Ліцензія-AGPL_v3-blue?style=for-the-badge)](LICENSE)

[English](README.md) | **Українська**

</div>

---

**Lumen** — це кастомна self-hosted версія [Immich](https://github.com/immich-app/immich), адаптована для особистого та сімейного використання з власним дизайном і функціоналом.

## Статус проєкту

- [x] Базовий форк на основі [`immich-app/immich@91d4ccc`](https://github.com/immich-app/immich/commit/91d4ccc)
- [ ] Оновлення дизайну та UI
- [ ] Кастомні функції та доопрацювання
- [ ] Деплой на домашній сервер

## Дизайн

- Власний SVG-логотип **Lumen**, фавікон, спінер завантаження та брендинг у заголовку вкладки (прибрано банер підтримки Immich).
- Два режими інтерфейсу з перемиканням (**Studio** та **Cinema**, `Alt+M`) і налаштовуваною світловою анімацією переходу в App Settings:
  - **Studio:** графітова палітра зі смарагдовим акцентом, згортаний лівий сайдбар і правий **Інспектор фото** (прев'ю, EXIF, локація, люди, теги, швидке відкриття / завантаження оригіналу).
  - **Cinema:** чистий OLED-чорний фон, автоприховування хедера при скролі, скляний overlay-сайдбар без зсуву сітки, Spotlight-зум із плавним заокругленням кутів та автозсувом крайніх фото, Ambilight-підсвітка, прозорий скраббер і **Слайдшоу** в 1 клік.
- Повноширинний рядок пошуку у верхній панелі та на сторінках Пошук, Альбоми, Люди й Місця.

## Функціонал

- Окремі вкладки **Усі** (`/all`), **Фото** (`/photos`) та **Відео** (`/videos`) із фільтрацією медіа (клік по логотипу веде на `/all`).
- Повна локалізація **EN / UK** (`i18n/en.json`, `i18n/uk.json`) для всіх кастомних елементів Lumen.
- Постійна оболонка навігації (`NavigationBar` + `UserSidebar`), hover-прелоад у сайдбарі та фоновий prefetch кешу для Альбомів і Місць.
- Коректна робота `Ctrl+A` у галереї на будь-якій розкладці клавіатури (UK / EN).

## Локальна розробка

Для розробки на ноутбуці з миттєвим оновленням у браузері (hot-reload) використовується Docker Compose у dev-режимі:

```bash
cp docker/example.env docker/.env
docker compose -f docker/docker-compose.dev.yml up
```

Після запуску:
- **Вебінтерфейс (hot-reload):** `http://localhost:3000`
- **API / Сервер:** `http://localhost:2283`

Зупинка:

```bash
docker compose -f docker/docker-compose.dev.yml down
# За бажанням зупинити сам сервіс Docker:
sudo systemctl stop docker
```

> [!TIP]
> Для продакшн-запуску на домашньому сервері (**HP EliteDesk 800 G3 SFF**) використовуй [`docker/docker-compose.lumen.yml`](docker/docker-compose.lumen.yml) — уже налаштовано апаратне транскодування Intel QuickSync та ліміти ОЗП під 8 ГБ DDR4.

## Цільове залізо

Запланований домашній сервер:
- **ПК:** HP EliteDesk 800 G3 SFF
- **CPU / GPU:** Intel Core i5-6500 (3.2 ГГц) · Intel HD Graphics 630 (апаратне транскодування QuickSync)
- **ОЗП:** 8 ГБ DDR4
- **Накопичувачі:** SSD 240 ГБ + додаткові слоти під диски для медіатеки

## Подяка та ліцензія

Проєкт базується на [Immich](https://github.com/immich-app/immich) і поширюється за ліцензією [AGPL-3.0](LICENSE).
