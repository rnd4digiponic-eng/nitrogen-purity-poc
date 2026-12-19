# Instalasi Backend

## Prasyarat

- PHP dan ekstensi sesuai `composer.json`.
- Composer, Node.js LTS, npm.
- MySQL 8, Redis, dan broker MQTT.

## Setup

```bash
cd backend
cp .env.example .env
composer install
php artisan key:generate
php artisan migrate --seed
npm ci
npm run build
```

Jalankan web, queue, consumer, dan scheduler sebagai process berbeda. Untuk local development dapat menggunakan `infra/docker-compose.yml` untuk service pendukung.

## Verifikasi

```bash
php artisan test
php artisan route:list
php artisan mqtt:consume --once
```

Pastikan token POS hanya disimpan sebagai hash, password Wi-Fi tidak masuk log, dan wildcard subscriber hanya menerima dua topik inbound.
