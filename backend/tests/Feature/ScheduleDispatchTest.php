<?php

namespace Tests\Feature;

use App\Domain\Fleet\Device;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Scheduling\Schedule;
use App\Domain\Tenancy\Outlet;
use App\Domain\Tenancy\Owner;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class ScheduleDispatchTest extends TestCase
{
    use RefreshDatabase;

    private function fixture(bool $online = true): Schedule
    {
        Queue::fake();
        $this->travelTo(\Carbon\CarbonImmutable::parse('2026-11-02T05:16:00Z'));
        $owner = Owner::create(['code' => 'scheduler-test', 'name' => 'Test owner']);
        $outlet = Outlet::create(['owner_id' => $owner->id, 'code' => 'scheduler-test', 'name' => 'Test outlet']);
        $device = Device::factory()->create(['current_owner_id' => $owner->id, 'current_outlet_id' => $outlet->id]);
        $device->state()->create(['online_status' => $online ? 'online' : 'offline', 'fsm' => 'idle']);

        return Schedule::create(['owner_id' => $owner->id, 'device_id' => $device->id,
            'cron_rule' => '16 12 * * *', 'timezone' => 'Asia/Jakarta', 'enabled' => true,
            'measurement_options' => ['timeout_ms' => 120000, 'emit_samples' => false],
            'next_run_at' => now('UTC')]);
    }

    public function test_due_schedule_creates_one_measurement_and_repeat_dispatch_does_not_duplicate(): void
    {
        $schedule = $this->fixture();
        $this->artisan('schedules:dispatch-due')->assertSuccessful();
        $command = DeviceCommand::sole();
        self::assertSame('measurement.start', $command->name);
        self::assertSame('schedule', $command->payload['data']['trigger']);
        self::assertSame(120, (int) $command->issued_at->diffInSeconds($command->expires_at));
        $this->assertDatabaseHas('schedule_runs', ['schedule_id' => $schedule->id, 'command_id' => $command->message_id, 'status' => 'created']);
        $this->assertDatabaseHas('measurements', ['id' => $command->message_id, 'trigger' => 'schedule']);
        self::assertSame('2026-11-03 05:16:00', $schedule->fresh()->next_run_at->format('Y-m-d H:i:s'));
        // Simulate replay of the same scheduled occurrence after a scheduler restart.
        $schedule->update(['next_run_at' => now('UTC')]);
        $this->artisan('schedules:dispatch-due')->assertSuccessful();
        $this->assertDatabaseCount('device_commands', 1);
        $this->assertDatabaseCount('schedule_runs', 1);
    }

    public function test_offline_schedule_records_failed_run_and_advances_without_sending_command(): void
    {
        $schedule = $this->fixture(false);
        $this->artisan('schedules:dispatch-due')->assertSuccessful();
        $this->assertDatabaseHas('schedule_runs', ['schedule_id' => $schedule->id, 'status' => 'failed', 'command_id' => null]);
        $this->assertDatabaseCount('device_commands', 0);
        self::assertTrue($schedule->fresh()->next_run_at->isFuture());
        Queue::assertNothingPushed();
    }

    public function test_future_and_disabled_schedules_are_not_dispatched(): void
    {
        $schedule = $this->fixture();
        $schedule->update(['enabled' => false]);
        $this->artisan('schedules:dispatch-due')->assertSuccessful();
        $schedule->update(['enabled' => true, 'next_run_at' => now('UTC')->addDay()]);
        $this->artisan('schedules:dispatch-due')->assertSuccessful();
        $this->assertDatabaseCount('schedule_runs', 0);
        self::assertSame(0, DB::table('device_commands')->count());
        Queue::assertNothingPushed();
    }
}
