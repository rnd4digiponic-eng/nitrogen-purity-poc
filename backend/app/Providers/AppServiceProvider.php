<?php

namespace App\Providers;

use App\Domain\Messaging\Contracts\MqttTransport;
use App\Domain\Messaging\Infrastructure\PhpMqttTransport;
use Illuminate\Support\ServiceProvider;
use InvalidArgumentException;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->singleton(MqttTransport::class, PhpMqttTransport::class);
    }

    public function boot(): void
    {
        $freshness = config('nitropurity.pos_measurement_freshness_seconds');
        if (! is_int($freshness) || $freshness < 60 || $freshness > 2_592_000) {
            throw new InvalidArgumentException('POS_MEASUREMENT_FRESHNESS_SECONDS harus 60..2592000.');
        }
    }
}
