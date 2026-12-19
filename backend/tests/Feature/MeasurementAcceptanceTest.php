<?php

namespace Tests\Feature;

use App\Application\CreateDeviceCommandService;
use App\Domain\Fleet\Device;
use App\Domain\Fleet\DeviceStateProjection;
use App\Domain\Measurement\Measurement;
use App\Domain\Messaging\IncomingMessageProcessor;
use App\Domain\Tenancy\Outlet;
use App\Domain\Tenancy\Owner;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestCase;

class MeasurementAcceptanceTest extends TestCase
{
    use RefreshDatabase;

    public function test_acceptance_stores_sql_datetime_in_utc_and_deduplicates(): void
    {
        Queue::fake();
        $owner = Owner::create(['code' => 'sim', 'name' => 'Test owner', 'status' => 'active']);
        $outlet = Outlet::create(['owner_id' => $owner->id, 'code' => 'sim', 'name' => 'Test outlet', 'status' => 'active']);
        $device = Device::factory()->create(['current_owner_id' => $owner->id, 'current_outlet_id' => $outlet->id]);
        DeviceStateProjection::create(['id' => (string) Str::uuid(), 'device_id' => $device->id, 'online_status' => 'online', 'fsm' => 'idle']);
        $command = app(CreateDeviceCommandService::class)->create($device, 'measurement.start',
            ['trigger' => 'api', 'timeout_ms' => 10000, 'emit_samples' => false], 'system', $device->id);
        $payload = json_decode(file_get_contents(base_path('../contracts/mqtt/fixtures/valid/response.measurement.start.accepted.json')), true);
        $payload['message_id'] = $command->message_id;
        $payload['data']['measurement_id'] = $command->message_id;
        $payload['data']['fsm'] = 'measurement_precheck';
        $payload['occurred_at'] = '2026-10-05T08:29:24.391Z';
        $raw = json_encode($payload, JSON_THROW_ON_ERROR);
        $processor = app(IncomingMessageProcessor::class);
        $processor->handle("nitropurity/{$device->hardware_id}/response", $raw);
        $processor->handle("nitropurity/{$device->hardware_id}/response", $raw);

        self::assertSame('accepted', $command->fresh()->status);
        self::assertSame('accepted', Measurement::findOrFail($command->message_id)->status);
        self::assertSame('2026-10-05 08:29:24', DB::table('measurements')->where('id', $command->message_id)->value('started_at'));
        self::assertSame(1, DB::table('device_messages')->where('message_id', $command->message_id)->count());
        self::assertSame($command->message_id, $device->state->fresh()->active_operation_id);
    }
}
