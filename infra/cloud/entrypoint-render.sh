#!/bin/sh
set -eu

PORT_VALUE="${PORT:-10000}"
case "$PORT_VALUE" in
  ''|*[!0-9]*)
    echo "[entrypoint] ERROR: PORT tidak valid: $PORT_VALUE" >&2
    exit 1
    ;;
esac

mkdir -p /etc/nginx/http.d /run/nginx /var/lib/nginx/tmp/client_body /var/lib/nginx/tmp/fastcgi
sed "s|\${PORT}|${PORT_VALUE}|g" /etc/nginx/templates/site.render.conf.template > /etc/nginx/http.d/default.conf
chown -R www-data:www-data /run/nginx /var/lib/nginx
nginx -t

if [ -z "${APP_URL:-}" ] && [ -n "${RENDER_EXTERNAL_URL:-}" ]; then
  export APP_URL="${RENDER_EXTERNAL_URL}"
elif [ -z "${APP_URL:-}" ] && [ -n "${APP_DOMAIN:-}" ]; then
  export APP_URL="https://${APP_DOMAIN}"
fi

if [ -z "${APP_KEY:-}" ]; then
  echo "[entrypoint] ERROR: APP_KEY wajib diisi di environment Render." >&2
  exit 1
fi

mkdir -p \
  /var/www/html/storage/framework/cache/data \
  /var/www/html/storage/framework/sessions \
  /var/www/html/storage/framework/views \
  /var/www/html/storage/logs \
  /var/www/html/storage/app/private/firmware \
  /var/www/html/bootstrap/cache
chown -R www-data:www-data /var/www/html/storage /var/www/html/bootstrap/cache

attempt=1
max_attempts=5
until su-exec www-data php /var/www/html/artisan migrate --seed --force; do
  if [ "$attempt" -ge "$max_attempts" ]; then
    echo "[entrypoint] ERROR: Database belum siap setelah ${max_attempts} percobaan." >&2
    exit 1
  fi
  echo "[entrypoint] Menunggu database siap (percobaan ${attempt}/${max_attempts})..."
  attempt=$((attempt + 1))
  sleep 3
done

su-exec www-data php /usr/local/bin/bootstrap-cloud.php
su-exec www-data php /var/www/html/artisan config:cache
su-exec www-data php /var/www/html/artisan route:cache
su-exec www-data php /var/www/html/artisan view:cache

exec /usr/bin/supervisord -c /etc/supervisor/conf.d/supervisord.conf

