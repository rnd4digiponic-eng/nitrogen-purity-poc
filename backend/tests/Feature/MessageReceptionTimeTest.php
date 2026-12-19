<?php

namespace Tests\Feature;

use App\Domain\Fleet\Device;
use App\Domain\Fleet\DeviceStateProjection;
use App\Domain\Messaging\IncomingMessageProcessor;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestCase;

class MessageReceptionTimeTest extends TestCase
{
    use RefreshDatabase;

    public function test_response_event_and_retry_update_reception_without_regressing_state(): void
    {
        Queue::fake();
        $this->freezeTime();
        $device = Device::factory()->create();
        $boot = (string) Str::uuid();
        DeviceStateProjection::create(['device_id' => $device->id, 'boot_id' => $boot,
            'fsm' => 'measurement_sampling', 'online_status' => 'offline', 'last_event_sequence' => 50,
            'last_seen_at' => now()->subHour()]);
        $processor = app(IncomingMessageProcessor::class);
        $response = file_get_contents(base_path('../contracts/mqtt/fixtures/valid/response.device.ping.completed.json'));
        $processor->handle("nitropurity/{$device->hardware_id}/response", $response);
        self::assertTrue($device->fresh('state')->state->last_seen_at->equalTo(now()->startOfSecond()));
        $this->travel(5)->seconds();
        // An older boot/FSM event is still a received message, not a current state update.
        $event = file_get_contents(base_path('../contracts/mqtt/fixtures/valid/event.fsm.changed.json'));
        $processor->handle("nitropurity/{$device->hardware_id}/event", $event);
        self::assertTrue($device->fresh('state')->state->last_seen_at->equalTo(now()->startOfSecond()));
        $this->travel(5)->seconds();
        $processor->handle("nitropurity/{$device->hardware_id}/event", $event);
        $state = $device->fresh('state')->state;
        self::assertTrue($state->last_seen_at->equalTo(now()->startOfSecond()));
        self::assertSame($boot, $state->boot_id);
        self::assertSame('measurement_sampling', $state->fsm);
        self::assertSame('offline', $state->online_status);
        $this->assertDatabaseCount('device_messages', 2);
        $this->travel(5)->seconds();
        try { $processor->handle("nitropurity/{$device->hardware_id}/event", '{}'); }
        catch (\InvalidArgumentException) { /* Invalid data must not claim device contact. */ }
        self::assertTrue($state->fresh()->last_seen_at->equalTo(now()->subSeconds(5)->startOfSecond()));
    }

    public function test_first_valid_response_creates_reception_projection(): void
    {
        $device = Device::factory()->create();
        app(IncomingMessageProcessor::class)->handle("nitropurity/{$device->hardware_id}/response",
            file_get_contents(base_path('../contracts/mqtt/fixtures/valid/response.device.ping.completed.json')));
        self::assertNotNull($device->fresh('state')->state->last_seen_at);
        self::assertNull($device->state->boot_id);
        self::assertNotSame('online', $device->state->online_status);
    }
}
