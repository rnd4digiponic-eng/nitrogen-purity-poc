<?php

namespace Tests\Feature;

use App\Domain\Fleet\Device;
use App\Domain\Messaging\Contracts\MqttTransport;
use App\Domain\Messaging\DeviceCommand;
use App\Jobs\PublishDeviceCommand;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class PublishCommandExpiryTest extends TestCase
{
    use RefreshDatabase;

    public function test_worker_expiring_a_job_before_handle_marks_command_expired_without_publishing(): void
    {
        config(['queue.connections.database.connection' => 'sqlite']);
        $transport = \Mockery::mock(MqttTransport::class);
        $transport->shouldNotReceive('publish');
        $this->app->instance(MqttTransport::class, $transport);
        $command = $this->command('queued', true);
        Queue::connection('database')->push(new PublishDeviceCommand($command->message_id), '', 'expiry-test');

        $this->artisan('queue:work', [
            'connection' => 'database', '--queue' => 'expiry-test',
            '--once' => true, '--sleep' => 0, '--tries' => 1,
        ])->assertSuccessful();

        $command->refresh();
        self::assertSame('expired', $command->status);
        self::assertSame('COMMAND_EXPIRED', $command->error_code);
        self::assertNull($command->published_at);
        $this->assertDatabaseCount('jobs', 0);
        $this->assertDatabaseCount('failed_jobs', 1);
    }

    public function test_failure_inside_acceptance_window_remains_publish_failed(): void
    {
        $command = $this->command('queued', false);
        (new PublishDeviceCommand($command->message_id))->failed(new \RuntimeException('test failure'));

        self::assertSame('publish_failed', $command->fresh()->status);
        self::assertSame('MQTT_PUBLISH_FAILED', $command->fresh()->error_code);
    }

    public static function responseStates(): array
    {
        return [['accepted'], ['completed']];
    }

    #[DataProvider('responseStates')]
    public function test_late_failed_callback_does_not_overwrite_a_device_response(string $status): void
    {
        $command = $this->command($status, true);
        (new PublishDeviceCommand($command->message_id))->failed(new \RuntimeException('late failure'));

        self::assertSame($status, $command->fresh()->status);
        self::assertNull($command->fresh()->error_code);
    }

    public function test_retry_does_not_republish_a_command_already_accepted_without_puback(): void
    {
        $command=$this->command('accepted',false);
        $transport=\Mockery::mock(MqttTransport::class);$transport->shouldNotReceive('publish');
        (new PublishDeviceCommand($command->message_id))->handle($transport);
        self::assertSame('accepted',$command->fresh()->status);
    }

    public function test_failed_attempt_releases_lock_and_retry_keeps_exact_wire(): void
    {
        $command=$this->command('queued',false);$job=new PublishDeviceCommand($command->message_id);
        $first=\Mockery::mock(MqttTransport::class);
        $first->shouldReceive('publish')->once()->with(\Mockery::type('string'),$command->wire_payload,1,false)->andThrow(new \RuntimeException('MQTT_PUBLISH_DEADLINE'));
        try {$job->handle($first);self::fail('Expected deadline failure');}catch (\RuntimeException $error){self::assertSame('MQTT_PUBLISH_DEADLINE',$error->getMessage());}
        self::assertNull($command->fresh()->published_at);self::assertSame('queued',$command->fresh()->status);
        $second=\Mockery::mock(MqttTransport::class);
        $second->shouldReceive('publish')->once()->with(\Mockery::type('string'),$command->wire_payload,1,false)
            ->andReturnUsing(function()use($command){$command->update(['status'=>'completed']);});
        $job->handle($second);
        self::assertSame('completed',$command->fresh()->status);self::assertNotNull($command->fresh()->published_at);
    }

    private function command(string $status, bool $expired): DeviceCommand
    {
        return DeviceCommand::create([
            'message_id' => (string) Str::uuid(), 'device_id' => Device::factory()->create()->id,
            'name' => 'device.snapshot.read', 'payload' => ['data' => []],
            'wire_payload' => '{}', 'payload_hash' => hash('sha256', '{}'),
            'actor_type' => 'system', 'status' => $status,
            'issued_at' => now('UTC')->subMinutes(2),
            'expires_at' => $expired ? now('UTC')->subMinute() : now('UTC')->addMinute(),
        ]);
    }
}
