FROM node:22-alpine AS assets
WORKDIR /build
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY backend/resources ./resources
COPY backend/vite.config.js ./vite.config.js
RUN npm run build

FROM php:8.4-fpm-alpine AS app
RUN apk add --no-cache ca-certificates $PHPIZE_DEPS linux-headers icu-dev libzip-dev unzip git \
 && docker-php-ext-install pdo_mysql pcntl intl opcache \
 && pecl install redis && docker-php-ext-enable redis \
 && apk del $PHPIZE_DEPS linux-headers
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
WORKDIR /var/www/html
COPY backend/composer.json backend/composer.lock ./
RUN composer install --no-dev --no-interaction --prefer-dist --no-scripts --no-progress
COPY backend/ .
RUN rm -f public/hot
COPY contracts/ /var/www/contracts/
COPY --from=assets /build/public/build ./public/build
RUN composer dump-autoload --optimize --no-dev && chown -R www-data:www-data storage bootstrap/cache
USER www-data
CMD ["php-fpm", "-F"]

FROM nginx:1.27-alpine AS web
COPY infra/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=app /var/www/html/public /var/www/html/public
