<?php

namespace Tests\Feature;

use App\Domain\Fleet\Device;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\IncomingMessageProcessor;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class HardwareHistoryTimestampTest extends TestCase
{
    use RefreshDatabase;

    public static function times(): array
    {
        return ['UTC' => ['2026-10-08T05:19:00.979Z', '2026-10-08 05:19:00'], 'unknown' => [null, null]];
    }

    #[DataProvider('times')]
    public function test_calibration_history_binds_sql_time_and_deduplicates(?string $wire, ?string $sql): void
    {
        Queue::fake();
        $device = Device::factory()->create();
        $p = $this->fixture('response.calibration.manual.apply.completed');
        $p['occurred_at'] = $wire;
        $p['time_valid'] = $wire !== null;
        $p['data']['calibration_id'] = $p['message_id'];
        DeviceCommand::create(['message_id'=>$p['message_id'], 'device_id'=>$device->id, 'name'=>$p['name'],
            'payload'=>['data'=>['reason'=>'Timestamp regression']], 'wire_payload'=>'{}', 'payload_hash'=>str_repeat('a',64),
            'status'=>'published', 'actor_type'=>'system', 'issued_at'=>now('UTC'), 'expires_at'=>now('UTC')->addMinute()]);
        $processor = app(IncomingMessageProcessor::class);
        for ($i=0; $i<2; $i++) $processor->handle("nitropurity/{$device->hardware_id}/response", json_encode($p));
        $this->assertDatabaseCount('calibrations', 1);
        self::assertSame($sql, DB::table('calibrations')->value('occurred_at'));
        self::assertSame('completed', DeviceCommand::firstOrFail()->status);
        $this->assertDatabaseCount('device_messages', 1);
    }

    #[DataProvider('times')]
    public function test_alarm_clear_binds_sql_time_and_uses_received_time_when_unknown(?string $wire, ?string $sql): void
    {
        Queue::fake();
        $this->travelTo(\Carbon\CarbonImmutable::parse('2026-10-08T06:00:00Z'));
        $device = Device::factory()->create();
        $processor = app(IncomingMessageProcessor::class);
        $processor->handle("nitropurity/{$device->hardware_id}/event", json_encode($this->fixture('event.alarm.raised')));
        $p = $this->fixture('event.alarm.cleared');
        $p['occurred_at'] = $wire;
        $p['time_valid'] = $wire !== null;
        for ($i=0; $i<2; $i++) $processor->handle("nitropurity/{$device->hardware_id}/event", json_encode($p));
        self::assertSame($sql ?? '2026-10-08 06:00:00', DB::table('device_alarms')->value('cleared_at'));
        self::assertFalse((bool) DB::table('device_alarms')->value('latched'));
        $this->assertDatabaseCount('device_alarms', 1);
        $this->assertDatabaseCount('device_messages', 2);
    }

    private function fixture(string $name): array
    {
        $payload = json_decode(file_get_contents(base_path('../contracts/mqtt/fixtures/valid/'.$name.'.json')), true);
        if (isset($payload['data']['details'])) $payload['data']['details'] = (object) $payload['data']['details'];
        return $payload;
    }
}
