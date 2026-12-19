<?php

namespace Tests\Unit;

use App\Support\DashboardTime;
use Carbon\Carbon;
use PHPUnit\Framework\TestCase;

class DashboardTimeTest extends TestCase
{
    public function test_browser_time_retains_utc_instant_and_escaped_fallback(): void
    {
        $date = Carbon::parse('2026-10-20T09:30:01.123+07:00');
        self::assertSame('<time datetime="2026-10-20T02:30:01.123Z" data-dashboard-time data-milliseconds="true">20-10-2026 09:30:01.123 WIB</time>',
            DashboardTime::display($date, milliseconds: true)->toHtml());
        self::assertSame('09:30:01 +07:00', $date->format('H:i:s P'));
        self::assertSame('&lt;unknown&gt;', DashboardTime::display(null, '<unknown>')->toHtml());
    }

    public function test_sql_and_iso_utc_convert_across_midnight_with_explicit_zone(): void
    {
        self::assertSame('09-10-2026 00:19:00 WIB', DashboardTime::format('2026-10-08 17:19:00'));
        self::assertSame('09-10-2026 00:19:00.979 WIB', DashboardTime::format('2026-10-08T17:19:00.979Z', milliseconds: true));
        self::assertSame('09-10-2026 00:19:00 WIB', DashboardTime::format('2026-10-09T01:19:00+08:00'));
    }

    public function test_null_is_not_now_and_carbon_input_is_not_mutated(): void
    {
        self::assertSame('-', DashboardTime::format(null));
        self::assertSame('Belum digunakan', DashboardTime::format('', 'Belum digunakan'));
        $date = Carbon::parse('2026-10-08 17:19:00', 'UTC');
        self::assertSame('09-10-2026 00:19:00 WIB', DashboardTime::format($date));
        self::assertSame('2026-10-08 17:19:00 UTC', $date->format('Y-m-d H:i:s e'));
    }

    public function test_schedule_zone_and_dst_are_explicit(): void
    {
        self::assertSame('09-10-2026 02:19:00 WIT', DashboardTime::format('2026-10-08T17:19:00Z', timezone: 'Asia/Jayapura'));
        self::assertSame('01-11-2026 01:30:00 America/New_York (UTC-04:00)', DashboardTime::format('2026-11-01T05:30:00Z', timezone: 'America/New_York'));
        self::assertSame('01-11-2026 01:30:00 America/New_York (UTC-05:00)', DashboardTime::format('2026-11-01T06:30:00Z', timezone: 'America/New_York'));
    }
}
