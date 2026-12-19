<?php

namespace Tests\Feature;

use App\Application\DeviceNitrogenReading;
use App\Domain\Fleet\Device;
use App\Domain\Identity\User;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\DeviceMessage;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class DeviceNitrogenReadingTest extends TestCase
{
    use RefreshDatabase;

    private function device(): Device
    {
        $device = Device::factory()->create();
        $device->state()->create(['boot_id' => (string) Str::uuid(), 'online_status' => 'online']);
        return $device->fresh('state');
    }

    private function message(Device $device, string $name, int $uptime, array $data, array $changes = []): DeviceMessage
    {
        $command = DeviceCommand::create(['message_id' => (string) Str::uuid(), 'device_id' => $device->id,
            'name' => $name, 'payload' => ['data' => ['changes' => $changes]], 'wire_payload' => '{}',
            'payload_hash' => str_repeat('a', 64), 'actor_type' => 'system', 'status' => 'completed',
            'issued_at' => now(), 'expires_at' => now()->addMinute()]);
        return DeviceMessage::create(['device_id' => $device->id, 'message_id' => $command->message_id,
            'name' => $name, 'topic_kind' => 'response', 'message_stage' => 'terminal', 'status' => 'completed',
            'boot_id' => $device->state->boot_id, 'received_at' => now(), 'payload_hash' => str_repeat('b', 64),
            'payload' => ['uptime_ms' => $uptime, 'data' => $data]]);
    }

    private function calculate(Device $device, DeviceMessage $reading): array
    {
        return app(DeviceNitrogenReading::class)->forReading($device, $reading);
    }

    public function test_confirmed_zero_and_nonzero_gases_are_used_without_persisting_measurements(): void
    {
        $device = $this->device();
        $reading = $this->message($device, 'sensor.read', 2000, ['oxygen_calibrated_percent' => 20.95, 'age_ms' => 100]);
        self::assertNull($this->calculate($device, $reading)['value']);
        $this->message($device, 'config.read', 1000, ['config_revision' => 1, 'measurement' => ['other_gases_percent' => 0]]);
        self::assertEqualsWithDelta(79.05, $this->calculate($device, $reading)['value'], 0.000001);
        $this->message($device, 'config.read', 1500, ['config_revision' => 2, 'measurement' => ['other_gases_percent' => 0.93]]);
        $result = $this->calculate($device, $reading);
        self::assertEqualsWithDelta(78.12, $result['value'], 0.000001);
        self::assertSame(2, $result['revision']);
        $this->assertDatabaseCount('measurements', 0);
        $this->assertDatabaseCount('device_commands', 3);
        $this->assertDatabaseCount('jobs', 0);
    }

    public function test_changes_require_confirmation_and_a_sample_after_that_confirmation(): void
    {
        $device = $this->device();
        $this->message($device, 'config.read', 1000, ['config_revision' => 1, 'measurement' => ['other_gases_percent' => 0]]);
        $old = $this->message($device, 'sensor.read', 2000, ['oxygen_calibrated_percent' => 20.95]);
        $update = $this->message($device, 'config.update', 3000,
            ['config_revision' => 2, 'applied_paths' => ['measurement.other_gases_percent']],
            [['path' => 'measurement.other_gases_percent', 'value' => 0.93]]);
        $update->update(['status' => 'failed']);
        self::assertEqualsWithDelta(79.05, $this->calculate($device, $old)['value'], 0.000001);
        $update->update(['status' => 'completed']);
        self::assertNull($this->calculate($device, $old)['value']);
        $cached = $this->message($device, 'sensor.read', 3100, ['oxygen_calibrated_percent' => 20.95, 'age_ms' => 200]);
        self::assertNull($this->calculate($device, $cached)['value']);
        $new = $this->message($device, 'sensor.read', 4000, ['oxygen_calibrated_percent' => 20.95, 'age_ms' => 200]);
        self::assertEqualsWithDelta(78.12, $this->calculate($device, $new)['value'], 0.000001);
        // A delayed older confirmation cannot replace the newer device uptime.
        $this->message($device, 'config.read', 1200, ['config_revision' => 1, 'measurement' => ['other_gases_percent' => 0]]);
        self::assertSame(2, $this->calculate($device, $new)['revision']);
    }

    public function test_boot_device_and_invalid_configuration_are_not_silently_substituted(): void
    {
        $device = $this->device();
        $other = $this->device();
        $this->message($other, 'config.read', 100, ['config_revision' => 1, 'measurement' => ['other_gases_percent' => 0]]);
        $reading = $this->message($device, 'sensor.read', 2000, ['oxygen_calibrated_percent' => 20.95]);
        self::assertNull($this->calculate($device, $reading)['value']);
        $config = $this->message($device, 'config.read', 1000, ['config_revision' => 1, 'measurement' => ['other_gases_percent' => 25]]);
        self::assertNull($this->calculate($device, $reading)['value']);
        $config->update(['boot_id' => (string) Str::uuid(), 'payload' => ['uptime_ms' => 1000, 'data' => ['config_revision' => 1, 'measurement' => ['other_gases_percent' => 0]]]]);
        self::assertNull($this->calculate($device, $reading)['value']);
        $device->state->update(['boot_id' => (string) Str::uuid()]);
        self::assertNull($this->calculate($device, $reading)['value']);
    }

    public function test_snapshot_and_stream_calculation_clamps_display_only(): void
    {
        $device = $this->device();
        $this->message($device, 'config.read', 1000, ['config_revision' => 1, 'measurement' => ['other_gases_percent' => 20]]);
        $snapshot = $this->message($device, 'device.snapshot.read', 2000, ['sensor' => ['oxygen_calibrated_percent' => 90, 'age_ms' => 100]]);
        self::assertEquals(0, $this->calculate($device, $snapshot)['value']);
        self::assertSame(90, $snapshot->fresh()->payload['data']['sensor']['oxygen_calibrated_percent']);
        $stream = $this->message($device, 'sensor.stream.sample', 3000, ['oxygen_calibrated_percent' => 1.5]);
        self::assertEquals(78.5, $this->calculate($device, $stream)['value']);
        $device->state->update(['online_status' => 'offline']);
        self::assertEquals(78.5, $this->calculate($device, $stream)['value']);
    }

    public function test_confirmed_metadata_is_available_before_a_compatible_sensor_sample(): void
    {
        $device = $this->device();
        $service = app(DeviceNitrogenReading::class);
        self::assertSame('config', $service->forReading($device, null)['action']);
        $this->message($device, 'config.read', 3000, ['config_revision' => 4, 'measurement' => ['other_gases_percent' => 0.93]]);
        $old = $this->message($device, 'sensor.read', 2000, ['oxygen_calibrated_percent' => 20.95]);
        $invalid = $this->message($device, 'sensor.read', 4000, []);
        foreach ([null, $old, $invalid] as $reading) {
            $result = $service->forReading($device, $reading);
            self::assertNull($result['value']);
            self::assertSame(0.93, $result['other_gases']);
            self::assertSame(4, $result['revision']);
            self::assertSame('sensor', $result['action']);
        }
        $this->message($device, 'config.update', 5000,
            ['config_revision' => 5, 'applied_paths' => ['measurement.other_gases_percent']],
            [['path' => 'measurement.other_gases_percent', 'value' => 1.1]]);
        $result = $service->forReading($device, $old);
        self::assertSame(1.1, $result['other_gases']);
        self::assertSame(5, $result['revision']);
        self::assertNull($result['value']);
        $next = $this->message($device, 'sensor.stream.sample', 6000, ['oxygen_calibrated_percent' => 20.95]);
        self::assertEqualsWithDelta(77.95, $service->forReading($device, $next)['value'], 0.000001);
        self::assertNull($service->forReading($device, $next)['action']);
        $device->state->update(['boot_id' => (string) Str::uuid()]);
        self::assertNull($service->forReading($device, $next)['other_gases']);
        self::assertSame('config', $service->forReading($device, $next)['action']);
    }

    public function test_monitoring_recovery_changes_from_config_to_sensor_without_automatic_commands(): void
    {
        $this->withoutVite();
        $this->seed();
        $device = $this->device();
        $user = User::create(['name' => 'Admin', 'email' => 'admin@example.test', 'password' => 'test-password',
            'status' => 'active', 'must_change_password' => false]);
        DB::table('user_roles')->insert(['user_id' => $user->id,
            'role_id' => DB::table('roles')->where('name', 'superadmin')->value('id'), 'owner_id' => null]);
        $this->actingAs($user)->get('/devices/'.$device->id.'?section=live')->assertOk()
            ->assertSee('data-sync-help', false)->assertSee('id="dashboard-sync-help"', false)
            ->assertSee('data-reading-help="config"', false)->assertDontSee('data-reading-help="sensor"', false);
        $this->assertDatabaseCount('device_commands', 0);
        $this->message($device, 'config.read', 3000, ['config_revision' => 7, 'measurement' => ['other_gases_percent' => 0.93]]);
        $response = $this->getJson('/devices/'.$device->id.'?section=live&panels=1')->assertOk();
        $html = $response->json('panels.readings');
        self::assertStringContainsString('0.9300 %', $html);
        self::assertStringContainsString('<dd>7</dd>', $html);
        self::assertStringNotContainsString('data-reading-help="config"', $html);
        self::assertStringContainsString('data-reading-help="sensor"', $html);
        $this->message($device, 'sensor.read', 4000, ['oxygen_calibrated_percent' => 20.95, 'age_ms' => 100]);
        $html = $this->getJson('/devices/'.$device->id.'?section=live&panels=1')->assertOk()->json('panels.readings');
        self::assertStringContainsString('78.1200 %', $html);
        self::assertStringNotContainsString('data-reading-help=', $html);
        $this->assertDatabaseCount('device_commands', 2);
        $this->assertDatabaseCount('jobs', 0);
    }

    public function test_viewer_gets_derived_value_without_full_configuration_or_cross_device_access(): void
    {
        $this->withoutVite();
        $this->seed();
        $device = $this->device();
        $this->message($device, 'config.read', 1000, ['config_revision' => 4,
            'measurement' => ['other_gases_percent' => 0.93], 'private_test_marker' => 'not-for-monitoring']);
        $this->message($device, 'sensor.read', 2000, ['oxygen_calibrated_percent' => 20.95]);
        $user = User::create(['name' => 'Viewer', 'email' => 'viewer@example.test', 'password' => 'test-password',
            'status' => 'active', 'must_change_password' => false]);
        // Explicitly grant only the dashboard read permission, without config.view.
        $role = DB::table('roles')->insertGetId(['name' => 'nitrogen_test_viewer', 'scope_type' => 'owner']);
        DB::table('role_permissions')->insert(['role_id' => $role, 'permission_id' => DB::table('permissions')->where('key', 'devices.view')->value('id')]);
        $owner = \App\Domain\Tenancy\Owner::create(['name' => 'Test owner', 'code' => 'test-owner', 'status' => 'active']);
        $device->update(['current_owner_id' => $owner->id]);
        $user->owners()->attach($owner->id);
        DB::table('user_roles')->insert(['user_id' => $user->id, 'role_id' => $role, 'owner_id' => $owner->id]);
        DB::table('user_device_scopes')->insert(['user_id' => $user->id, 'device_id' => $device->id]);
        $response = $this->actingAs($user)->getJson('/devices/'.$device->id.'?panels=1')->assertOk();
        $response->assertJsonPath('config', null);
        self::assertStringContainsString('78.1200 %', $response->json('panels.readings'));
        self::assertStringNotContainsString('not-for-monitoring', $response->getContent());
        $device->state->update(['boot_id' => (string) Str::uuid()]);
        $html = $this->getJson('/devices/'.$device->id.'?section=live&panels=1')->assertOk()->json('panels.readings');
        self::assertStringContainsString('Belum tersedia', $html);
        self::assertStringNotContainsString('data-reading-help=', $html);
        $this->postJson('/api/v1/devices/'.$device->id.'/config/refresh', ['sections' => ['all']], ['Idempotency-Key' => (string) Str::uuid()])->assertForbidden();
        $this->get('/devices/'.$this->device()->id)->assertNotFound();
    }
}
