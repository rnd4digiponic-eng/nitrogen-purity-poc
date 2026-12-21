<?php

namespace Tests\Feature;

use App\Domain\Fleet\Device;
use App\Domain\Fleet\DeviceStateProjection;
use App\Domain\Measurement\Measurement;
use App\Domain\Messaging\DeviceMessage;
use App\Domain\Messaging\IncomingMessageProcessor;
use App\Domain\Tenancy\Outlet;
use App\Domain\Tenancy\Owner;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class MeasurementSampleTimestampTest extends TestCase
{
    use RefreshDatabase;

    public static function deviceTimes(): array
    {
        return [
            'fractional UTC' => ['2026-10-08T05:19:00.979Z', '2026-10-08 05:19:00'],
            'whole seconds UTC' => ['2026-10-08T05:19:00Z', '2026-10-08 05:19:00'],
            'unknown device time' => [null, null],
        ];
    }

    #[DataProvider('deviceTimes')]
    public function test_live_sample_stores_sql_datetime_and_preserves_wire_time(?string $wireTime, ?string $sqlTime): void
    {
        Queue::fake();
        $owner = Owner::create(['code'=>'sample-test', 'name'=>'Sample test', 'status'=>'active']);
        $outlet = Outlet::create(['owner_id'=>$owner->id, 'code'=>'sample-test', 'name'=>'Sample test', 'status'=>'active']);
        $device = Device::factory()->create(['current_owner_id'=>$owner->id, 'current_outlet_id'=>$outlet->id]);
        $payload = json_decode(file_get_contents(base_path('../contracts/mqtt/fixtures/valid/event.measurement.sample.json')), true);
        $payload['occurred_at'] = $wireTime;
        $payload['time_valid'] = $wireTime !== null;
        Measurement::create([
            'id' => $payload['data']['measurement_id'],
            'device_id' => $device->id,
            'owner_id' => $owner->id,
            'outlet_id' => $outlet->id,
            'status' => 'accepted',
            'trigger' => 'dashboard',
            'sample_count' => 0,
        ]);
        $raw = json_encode($payload, JSON_THROW_ON_ERROR);
        $processor = app(IncomingMessageProcessor::class);
        $processor->handle("nitropurity/{$device->hardware_id}/event", $raw);
        $processor->handle("nitropurity/{$device->hardware_id}/event", $raw);

        $this->assertDatabaseCount('measurement_samples', 1);
        $this->assertDatabaseCount('device_messages', 1);
        self::assertSame($sqlTime, DB::table('measurement_samples')->value('occurred_at'));
        self::assertSame($wireTime, DeviceMessage::firstOrFail()->payload['occurred_at']);
        self::assertSame($wireTime !== null, DeviceMessage::firstOrFail()->payload['time_valid']);
        $measurement = Measurement::findOrFail($payload['data']['measurement_id']);
        self::assertSame('active', $measurement->status);
        self::assertNull($measurement->completed_at);
        self::assertNull($measurement->nitrogen_percent_calculated);
        self::assertNotSame('stable', $measurement->quality);
    }
    public function test_late_sample_does_not_reopen_a_terminal_measurement(): void
    {
        Queue::fake();
        $owner=Owner::create(['code'=>'late-sample','name'=>'Late sample']);
        $outlet=Outlet::create(['owner_id'=>$owner->id,'code'=>'late','name'=>'Late']);
        $device=Device::factory()->create(['current_owner_id'=>$owner->id,'current_outlet_id'=>$outlet->id]);
        $payload=json_decode(file_get_contents(base_path('../contracts/mqtt/fixtures/valid/event.measurement.sample.json')),true);
        $measurement=Measurement::create(['id'=>$payload['data']['measurement_id'],'device_id'=>$device->id,
            'owner_id'=>$owner->id,'outlet_id'=>$outlet->id,'status'=>'completed','quality'=>'stable',
            'sample_count'=>20,'nitrogen_percent_calculated'=>99.8,'trigger'=>'dashboard','completed_at'=>now()]);
        app(IncomingMessageProcessor::class)->handle("nitropurity/{$device->hardware_id}/event",json_encode($payload));
        self::assertSame('completed',$measurement->fresh()->status);
        self::assertSame('stable',$measurement->fresh()->quality);
        self::assertSame(20,$measurement->fresh()->sample_count);
        self::assertEquals(99.8,$measurement->fresh()->nitrogen_percent_calculated);
        $this->assertDatabaseCount('measurement_samples',1);
    }

    public function test_sample_from_unknown_external_command_does_not_create_orphan_measurement(): void
    {
        Queue::fake();
        $owner = Owner::create(['code' => 'ext-sample', 'name' => 'External sample', 'status' => 'active']);
        $outlet = Outlet::create(['owner_id' => $owner->id, 'code' => 'ext', 'name' => 'External', 'status' => 'active']);
        $device = Device::factory()->create(['current_owner_id' => $owner->id, 'current_outlet_id' => $outlet->id]);
        $payload = json_decode(file_get_contents(base_path('../contracts/mqtt/fixtures/valid/event.measurement.sample.json')), true);
        $raw = json_encode($payload, JSON_THROW_ON_ERROR);

        app(IncomingMessageProcessor::class)->handle("nitropurity/{$device->hardware_id}/event", $raw);

        $this->assertDatabaseCount('device_messages', 1);
        $this->assertDatabaseCount('measurements', 0);
        $this->assertDatabaseCount('measurement_samples', 0);
        self::assertSame(
            $payload['data']['oxygen_raw_percent'],
            DeviceStateProjection::where('device_id', $device->id)->firstOrFail()->sensor['oxygen_raw_percent']
        );
    }

    public function test_sample_from_other_device_does_not_mutate_existing_measurement(): void
    {
        Queue::fake();
        $owner = Owner::create(['code' => 'cross-dev', 'name' => 'Cross device', 'status' => 'active']);
        $outlet = Outlet::create(['owner_id' => $owner->id, 'code' => 'cross', 'name' => 'Cross', 'status' => 'active']);
        $deviceA = Device::factory()->create(['current_owner_id' => $owner->id, 'current_outlet_id' => $outlet->id]);
        $deviceB = Device::factory()->create(['current_owner_id' => $owner->id, 'current_outlet_id' => $outlet->id]);
        $payload = json_decode(file_get_contents(base_path('../contracts/mqtt/fixtures/valid/event.measurement.sample.json')), true);
        $measurement = Measurement::create([
            'id' => $payload['data']['measurement_id'],
            'device_id' => $deviceA->id,
            'owner_id' => $owner->id,
            'outlet_id' => $outlet->id,
            'status' => 'queued',
            'trigger' => 'dashboard',
            'sample_count' => 0,
        ]);
        $raw = json_encode($payload, JSON_THROW_ON_ERROR);

        app(IncomingMessageProcessor::class)->handle("nitropurity/{$deviceB->hardware_id}/event", $raw);

        $this->assertDatabaseCount('measurement_samples', 0);
        self::assertSame('queued', $measurement->fresh()->status);
        self::assertSame(0, (int) $measurement->fresh()->sample_count);
    }

}
