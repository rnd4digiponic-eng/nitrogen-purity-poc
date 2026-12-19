<?php

namespace Tests\Feature;

use App\Domain\Messaging\DeviceCommand;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class CommandTimeoutReconcilerTest extends TestCase
{
    use RefreshDatabase;

    public function test_offline_ping_expires_after_acceptance_window_without_republishing_or_fake_result(): void
    {
        \Illuminate\Support\Facades\Queue::fake();
        $this->travelTo(now('UTC')->startOfSecond());
        $device = \App\Domain\Fleet\Device::factory()->create();
        $device->state()->create(['online_status' => 'offline', 'fsm' => 'idle']);
        $command = app(\App\Application\CreateDeviceCommandService::class)
            ->create($device, 'device.ping', [], 'system', null, 15);
        // Broker acknowledgment without a device response, as in the reported incident.
        $command->update(['status' => 'published', 'published_at' => now('UTC')]);
        $this->travel(14)->seconds();
        $this->artisan('commands:reconcile-timeouts')->assertSuccessful();
        self::assertSame('published', $command->fresh()->status);
        $this->travel(2)->seconds();
        $this->artisan('commands:reconcile-timeouts')->assertSuccessful();
        $command->refresh();
        self::assertSame('expired', $command->status);
        self::assertSame('COMMAND_EXPIRED', $command->error_code);
        self::assertNull($command->accepted_at);
        self::assertNull($command->terminal_at);
        $this->assertDatabaseCount('device_messages', 0);
        $this->assertDatabaseCount('device_commands', 1);
        $this->artisan('commands:reconcile-timeouts')->assertSuccessful();
        self::assertSame('expired', $command->fresh()->status);
        $this->assertDatabaseCount('device_commands', 1);
    }

    public function test_unaccepted_command_expires_but_accepted_command_uses_monotonic_operation_budget(): void
    {
        $this->seed();
        $device=\App\Domain\Fleet\Device::factory()->create();
        $base=['device_id'=>$device->id,'wire_payload'=>'{}','payload_hash'=>str_repeat('a',64),'actor_type'=>'system'];
        DeviceCommand::create($base+[
            'message_id'=>(string)Str::uuid(),'name'=>'device.ping','payload'=>['data'=>[]],
            'status'=>'published','issued_at'=>now()->subMinutes(2),'expires_at'=>now()->subMinute(),
        ]);
        $accepted=DeviceCommand::create($base+[
            'message_id'=>(string)Str::uuid(),'name'=>'measurement.start',
            'payload'=>['data'=>['timeout_ms'=>10_000]],'status'=>'accepted',
            'issued_at'=>now()->subMinutes(5),'expires_at'=>now()->subMinutes(4),
            'accepted_at'=>now()->subSeconds(131),
        ]);

        $this->artisan('commands:reconcile-timeouts')->assertSuccessful();
        self::assertDatabaseHas('device_commands',['name'=>'device.ping','status'=>'expired']);
        self::assertSame('terminal_timeout',$accepted->fresh()->status);
    }
}
