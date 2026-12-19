<?php

namespace Tests\Feature;

use App\Application\CreateDeviceCommandService;
use App\Application\ReconcileUnacceptedMeasurements;
use App\Domain\Fleet\Device;
use App\Domain\Fleet\DeviceStateProjection;
use App\Domain\Measurement\Measurement;
use App\Domain\Messaging\Contracts\MqttTransport;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\IncomingMessageProcessor;
use App\Domain\Tenancy\Outlet;
use App\Domain\Tenancy\Owner;
use App\Jobs\PublishDeviceCommand;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class MeasurementDeliveryStatusTest extends TestCase
{
    use RefreshDatabase;

    public static function deliveryFailures(): array
    {
        return [[true, 'expired', 'COMMAND_EXPIRED'], [false, 'publish_failed', 'MQTT_PUBLISH_FAILED']];
    }

    #[DataProvider('deliveryFailures')]
    public function test_publisher_failure_updates_queued_history_without_creating_a_result(bool $expired, string $status, string $code): void
    {
        $command = $this->measurementCommand();
        if ($expired) {
            $command->update(['expires_at' => now('UTC')->subSecond()]);
        }
        (new PublishDeviceCommand($command->message_id))->failed(new \RuntimeException('test delivery failure'));

        $measurement = Measurement::findOrFail($command->message_id);
        self::assertSame($status, $command->fresh()->status);
        self::assertSame($status, $measurement->status);
        self::assertSame($code, $measurement->terminal_error_code);
        self::assertNull($measurement->quality);
        self::assertNull($measurement->completed_at);
        self::assertNull($measurement->nitrogen_percent_calculated);
    }

    public function test_expiry_inside_handle_does_not_publish(): void
    {
        $command = $this->measurementCommand();
        $command->update(['expires_at' => now('UTC')->subSecond()]);
        $transport = \Mockery::mock(MqttTransport::class);
        $transport->shouldNotReceive('publish');
        (new PublishDeviceCommand($command->message_id))->handle($transport);

        self::assertSame('expired', Measurement::findOrFail($command->message_id)->status);
        self::assertNull($command->fresh()->published_at);
    }

    public function test_reconciler_repairs_historical_expiry_and_preserves_device_responses(): void
    {
        $old = $this->measurementCommand();
        $old->update(['status' => 'expired']);
        $accepted = $this->measurementCommand();
        $accepted->update(['status' => 'accepted', 'accepted_at' => now('UTC')]);
        Measurement::findOrFail($accepted->message_id)->update(['status' => 'accepted']);
        $completed = $this->measurementCommand();
        $completed->update(['status' => 'completed']);
        Measurement::findOrFail($completed->message_id)->update(['status' => 'completed', 'quality' => 'stable']);
        foreach ([$accepted, $completed] as $command) {
            (new PublishDeviceCommand($command->message_id))->failed(new \RuntimeException('late callback'));
        }

        $this->artisan('commands:reconcile-timeouts')->assertSuccessful();
        self::assertSame('expired', Measurement::findOrFail($old->message_id)->status);
        self::assertSame('accepted', Measurement::findOrFail($accepted->message_id)->status);
        self::assertSame('completed', Measurement::findOrFail($completed->message_id)->status);
        self::assertSame('stable', Measurement::findOrFail($completed->message_id)->quality);
        self::assertSame(0, app(ReconcileUnacceptedMeasurements::class)->sync());
    }

    public function test_late_terminal_still_reconciles_expired_measurement_idempotently(): void
    {
        $command = $this->measurementCommand();
        $command->update(['status' => 'expired']);
        app(ReconcileUnacceptedMeasurements::class)->sync($command->message_id);
        $payload = json_decode(file_get_contents(base_path('../contracts/mqtt/fixtures/valid/response.measurement.start.completed.json')), true);
        $payload['message_id'] = $command->message_id;
        $payload['data']['measurement_id'] = $command->message_id;
        $raw = json_encode($payload, JSON_THROW_ON_ERROR);
        $topic = 'nitropurity/'.$command->device->hardware_id.'/response';
        app(IncomingMessageProcessor::class)->handle($topic, $raw);
        app(IncomingMessageProcessor::class)->handle($topic, $raw);

        self::assertSame('completed', $command->fresh()->status);
        $measurement = Measurement::findOrFail($command->message_id);
        self::assertSame('completed', $measurement->status);
        self::assertSame('stable', $measurement->quality);
        self::assertNull($measurement->terminal_error_code);
        self::assertSame($command->device->current_outlet_id, $measurement->outlet_id);
        self::assertSame(0, app(ReconcileUnacceptedMeasurements::class)->sync());
        $this->assertDatabaseCount('measurements', 1);
    }

    public function test_scoped_repair_does_not_touch_another_device(): void
    {
        $target = $this->measurementCommand();
        $other = $this->measurementCommand();
        foreach ([$target, $other] as $command) {
            $command->update(['status' => 'expired']);
        }
        self::assertSame(1, app(ReconcileUnacceptedMeasurements::class)->sync(deviceId: $target->device_id));
        self::assertSame('expired', Measurement::findOrFail($target->message_id)->status);
        self::assertSame('queued', Measurement::findOrFail($other->message_id)->status);
    }

    private function measurementCommand(): DeviceCommand
    {
        Queue::fake();
        $owner = Owner::create(['code' => (string) Str::uuid(), 'name' => 'Simulation test', 'status' => 'active']);
        $outlet = Outlet::create(['owner_id' => $owner->id, 'code' => (string) Str::uuid(), 'name' => 'Simulation test', 'status' => 'active']);
        $device = Device::factory()->create(['current_owner_id' => $owner->id, 'current_outlet_id' => $outlet->id]);
        DeviceStateProjection::create(['id' => (string) Str::uuid(), 'device_id' => $device->id, 'online_status' => 'online', 'fsm' => 'idle']);

        return app(CreateDeviceCommandService::class)->create($device, 'measurement.start',
            ['trigger' => 'api', 'timeout_ms' => 10000, 'emit_samples' => false], 'system', $device->id);
    }
}
