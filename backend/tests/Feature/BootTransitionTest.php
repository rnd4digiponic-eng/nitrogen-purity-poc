<?php

namespace Tests\Feature;

use App\Domain\Fleet\Device;
use App\Domain\Fleet\DeviceStateProjection;
use App\Domain\Messaging\IncomingMessageProcessor;
use App\Domain\Messaging\MqttPayloadValidator;
use App\Application\RealtimeUpdatePublisher;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class BootTransitionTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Queue::fake();
    }

    public function test_new_boot_events_after_prior_boot_updates_projection_to_online(): void
    {
        $device = Device::factory()->create(['hardware_id' => '020000000104']);

        $processor = new IncomingMessageProcessor(
            $this->app->make(MqttPayloadValidator::class),
            $this->app->make(RealtimeUpdatePublisher::class)
        );

        $oldBootId = (string) Str::uuid();
        $newBootId = (string) Str::uuid();

        // 1. Prior boot was online then offline
        $processor->handle('nitropurity/020000000104/event', json_encode([
            'message_id' => (string) Str::uuid(),
            'name' => 'device.connection',
            'occurred_at' => now('UTC')->subMinutes(5)->toISOString(),
            'time_valid' => true,
            'uptime_ms' => 1000,
            'boot_id' => $oldBootId,
            'sequence' => 20,
            'connection_seq' => 5,
            'data' => ['status' => 'online', 'reason' => 'mqtt_connected'],
        ]));

        $processor->handle('nitropurity/020000000104/event', json_encode([
            'message_id' => (string) Str::uuid(),
            'name' => 'device.connection',
            'occurred_at' => null,
            'time_valid' => false,
            'uptime_ms' => 60000,
            'boot_id' => $oldBootId,
            'sequence' => 0,
            'connection_seq' => 5,
            'data' => ['status' => 'offline', 'reason' => 'mqtt_lwt'],
        ]));

        $state = DeviceStateProjection::query()->where('device_id', $device->id)->first();
        self::assertNotNull($state);
        self::assertSame('offline', $state->online_status);
        self::assertSame($oldBootId, $state->boot_id);

        // 2. New boot starts: wifi.connected (seq 1), mqtt.connected (seq 2), then device.connection online (seq 3)
        $processor->handle('nitropurity/020000000104/event', json_encode([
            'message_id' => (string) Str::uuid(),
            'name' => 'wifi.connected',
            'occurred_at' => now('UTC')->toISOString(),
            'time_valid' => true,
            'uptime_ms' => 100,
            'boot_id' => $newBootId,
            'sequence' => 1,
            'connection_seq' => 1,
            'data' => ['slot' => 'primary', 'ssid' => 'Simulator-Primary', 'rssi_dbm' => -50, 'ip_address' => '127.0.0.1'],
        ]));

        $processor->handle('nitropurity/020000000104/event', json_encode([
            'message_id' => (string) Str::uuid(),
            'name' => 'mqtt.connected',
            'occurred_at' => now('UTC')->toISOString(),
            'time_valid' => true,
            'uptime_ms' => 200,
            'boot_id' => $newBootId,
            'sequence' => 2,
            'connection_seq' => 1,
            'data' => ['session_present' => false, 'active_wifi_slot' => 'primary'],
        ]));

        $processor->handle('nitropurity/020000000104/event', json_encode([
            'message_id' => (string) Str::uuid(),
            'name' => 'device.connection',
            'occurred_at' => now('UTC')->toISOString(),
            'time_valid' => true,
            'uptime_ms' => 300,
            'boot_id' => $newBootId,
            'sequence' => 3,
            'connection_seq' => 1,
            'data' => ['status' => 'online', 'reason' => 'mqtt_connected'],
        ]));

        $state->refresh();
        self::assertSame('online', $state->online_status);
        self::assertSame($newBootId, $state->boot_id);

        // Replayed online/boot events must not switch back to an older boot.
        foreach (['device.connection' => ['status' => 'online', 'reason' => 'mqtt_connected'],
            'device.booted' => ['reset_reason' => 'power_on', 'firmware_version' => 'old',
                'previous_firmware_version' => null, 'self_test_passed' => true, 'pending_ota_command_id' => null]] as $name => $data) {
            $processor->handle('nitropurity/020000000104/event', json_encode([
                'message_id' => (string) Str::uuid(), 'name' => $name,
                'occurred_at' => now('UTC')->toISOString(), 'time_valid' => true,
                'uptime_ms' => 1000, 'boot_id' => $oldBootId,
                'sequence' => 21, 'connection_seq' => 5, 'data' => $data,
            ], JSON_THROW_ON_ERROR));
            $state->refresh();
            self::assertSame($newBootId, $state->boot_id);
            self::assertSame('online', $state->online_status);
        }
        self::assertSame(1, (int) $state->connection_seq);
        self::assertSame(3, (int) $state->last_event_sequence);

        // 3. Stale LWT from the old boot must be ignored
        $processor->handle('nitropurity/020000000104/event', json_encode([
            'message_id' => (string) Str::uuid(),
            'name' => 'device.connection',
            'occurred_at' => null,
            'time_valid' => false,
            'uptime_ms' => 70000,
            'boot_id' => $oldBootId,
            'sequence' => 0,
            'connection_seq' => 5,
            'data' => ['status' => 'offline', 'reason' => 'mqtt_lwt'],
        ]));

        $state->refresh();
        self::assertSame('online', $state->online_status);
        self::assertSame($newBootId, $state->boot_id);
    }

    public function test_reconnect_ignores_previous_connection_lwt_but_accepts_current_lwt(): void
    {
        $device = Device::factory()->create(['hardware_id' => '020000000104']);
        $bootId = (string) Str::uuid();
        $processor = $this->app->make(IncomingMessageProcessor::class);
        foreach ([[1, 1, 'online'], [3, 2, 'online'], [0, 1, 'offline'], [0, 2, 'offline']] as $index => [$sequence, $connection, $status]) {
            $processor->handle('nitropurity/020000000104/event', json_encode([
                'message_id' => (string) Str::uuid(),
                'name' => 'device.connection',
                'occurred_at' => $status === 'online' ? now('UTC')->toISOString() : null,
                'time_valid' => $status === 'online',
                'uptime_ms' => 1000,
                'boot_id' => $bootId,
                'sequence' => $sequence,
                'connection_seq' => $connection,
                'data' => ['status' => $status, 'reason' => $status === 'online' ? 'mqtt_connected' : 'mqtt_lwt'],
            ], JSON_THROW_ON_ERROR));
            $state = DeviceStateProjection::where('device_id', $device->id)->firstOrFail();
            self::assertSame($index === 3 ? 'offline' : 'online', $state->online_status);
            self::assertSame($bootId, $state->boot_id);
            self::assertSame($index === 0 ? 1 : 2, (int) $state->connection_seq);
            self::assertSame($index === 0 ? 1 : 3, (int) $state->last_event_sequence);
        }
    }
}
