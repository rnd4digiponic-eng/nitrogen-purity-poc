<?php

namespace App\Support;

use Carbon\CarbonImmutable;
use DateTimeInterface;
use Illuminate\Support\HtmlString;

final class DashboardTime
{
    public const TIMEZONE = 'Asia/Jakarta';

    // Keep a UTC instant for browser-local presentation; WIB is the no-JavaScript fallback.
    public static function display(DateTimeInterface|string|null $value, string $empty = '-', bool $milliseconds = false): HtmlString
    {
        if ($value === null || $value === '') {
            return new HtmlString(e($empty));
        }

        $instant = CarbonImmutable::parse($value, 'UTC')->utc()->format('Y-m-d\TH:i:s.v\Z');

        return new HtmlString('<time datetime="'.e($instant).'" data-dashboard-time data-milliseconds="'.($milliseconds ? 'true' : 'false').'">'
            .e(self::format($value, $empty, milliseconds: $milliseconds)).'</time>');
    }

    // Presentation only: timezone-less database strings are UTC. Never mutate model dates.
    public static function format(DateTimeInterface|string|null $value, string $empty = '-', string $timezone = self::TIMEZONE, bool $milliseconds = false): string
    {
        if ($value === null || $value === '') {
            return $empty;
        }

        $date = CarbonImmutable::parse($value, 'UTC')->setTimezone($timezone);
        $label = match ($timezone) {
            'Asia/Jakarta' => 'WIB',
            'Asia/Makassar' => 'WITA',
            'Asia/Jayapura' => 'WIT',
            default => $timezone.' (UTC'.$date->format('P').')',
        };

        return $date->format($milliseconds ? 'd-m-Y H:i:s.v' : 'd-m-Y H:i:s').' '.$label;
    }
}
