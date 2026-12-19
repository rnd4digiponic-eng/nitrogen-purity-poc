<?php

namespace Tests\Feature;

use App\Domain\Monitoring\SchedulerHealth;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

class SchedulerHealthTest extends TestCase
{
    public function test_health_requires_fresh_tick_and_successful_tasks_and_detects_staleness(): void
    {
        $this->travelTo(now('UTC')->startOfMinute());
        $health = app(SchedulerHealth::class);
        self::assertSame('unavailable', $health->snapshot()['status']);
        $health->tick();
        self::assertSame('degraded', $health->snapshot()['status']);
        foreach (SchedulerHealth::TASKS as $task) {
            $health->completed($task, true);
        }
        $this->artisan('scheduler:health')->assertSuccessful();
        $this->travel(181)->seconds();
        self::assertSame('unavailable', $health->snapshot()['status']);
        $health->tick();
        self::assertSame('degraded', $health->snapshot()['status']);
        self::assertSame('stale', $health->snapshot()['tasks'][SchedulerHealth::TASKS[0]]['status']);
        $this->artisan('scheduler:health')->assertFailed();
    }

    public function test_scheduled_exit_hooks_record_failure_and_recovery_without_claiming_success_on_tick(): void
    {
        $schedule = app(Schedule::class);
        $health = app(SchedulerHealth::class);
        $health->tick();
        foreach (SchedulerHealth::TASKS as $task) {
            $event = collect($schedule->events())->first(fn ($event) => str_contains($event->command ?? '', $task));
            self::assertNotNull($event);
            self::assertSame('* * * * *', $event->expression);
            self::assertTrue($event->onOneServer);
            self::assertTrue($event->withoutOverlapping);
            $event->finish($this->app, 1);
            self::assertSame('failed', $health->snapshot()['tasks'][$task]['status']);
            $event->finish($this->app, 0);
            self::assertSame('ok', $health->snapshot()['tasks'][$task]['status']);
        }
        self::assertSame('healthy', $health->snapshot()['status']);
    }

    public function test_cache_failure_is_unavailable_and_does_not_leak_diagnostics(): void
    {
        Cache::shouldReceive('get')->once()->andThrow(new \RuntimeException('private-cache-credential'));
        $snapshot = app(SchedulerHealth::class)->snapshot();
        self::assertSame('unavailable', $snapshot['status']);
        self::assertStringNotContainsString('private-cache-credential', json_encode($snapshot));
    }
}
