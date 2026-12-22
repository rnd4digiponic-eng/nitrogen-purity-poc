<?php

namespace Tests\Feature;

use App\Domain\Fleet\Device;
use App\Domain\Identity\User;
use App\Domain\Measurement\Measurement;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\DeviceMessage;
use App\Domain\Scheduling\Schedule;
use App\Domain\Scheduling\ScheduleRun;
use App\Domain\Tenancy\Outlet;
use App\Domain\Tenancy\Owner;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestCase;

class CommandAuditLookupTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->seed();
        Queue::fake();
    }

    public function test_superadmin_can_trace_command_uuid_with_wib_timestamps_redaction_and_correlated_messages(): void
    {
        $owner = Owner::create(['code' => 'spbu-owner', 'name' => 'PT Pertamina Uji', 'status' => 'active']);
        $outlet = Outlet::create(['owner_id' => $owner->id, 'code' => 'spbu-1', 'name' => 'SPBU Uji']);
        $device = Device::factory()->create([
            'name' => 'Nitrogen Uji SPBU',
            'hardware_id' => '489d312fa224',
            'current_owner_id' => $owner->id,
            'current_outlet_id' => $outlet->id,
        ]);
        $superadmin = $this->userWithRole('superadmin', email: 'auditor-super@example.test');

        // 1. Trace a sensitive wifi.config.update command to verify complete secret redaction.
        $wifiId = (string) Str::uuid();
        DeviceCommand::create([
            'message_id' => $wifiId,
            'device_id' => $device->id,
            'name' => 'wifi.config.update',
            'payload' => [
                'message_id' => $wifiId,
                'name' => 'wifi.config.update',
                'data' => [
                    'slot' => 'primary',
                    'ssid' => 'OutletWifi',
                    'password' => 'super-secret-wifi-pass',
                    'token' => 'secret-download-token',
                    'url' => 'https://private.example.test/firmware.bin?sig=secret',
                    'reason' => 'Perbarui kredensial Wi-Fi',
                ],
            ],
            'wire_payload' => '{"raw_wire_marker":"never-expose-wire-payload"}',
            'payload_hash' => hash('sha256', 'wifi-req'),
            'status' => 'completed',
            'issued_at' => '2026-12-22 01:00:00.123',
            'expires_at' => '2026-12-22 01:01:00.123',
            'published_at' => '2026-12-22 01:00:00.456',
            'accepted_at' => '2026-12-22 01:00:00.789',
            'terminal_at' => '2026-12-22 01:00:05.789',
            'actor_type' => 'user',
            'actor_id' => $superadmin->id,
        ]);

        DeviceMessage::create([
            'device_id' => $device->id,
            'message_id' => $wifiId,
            'topic_kind' => 'response',
            'message_stage' => 'terminal',
            'name' => 'wifi.config.update',
            'status' => 'completed',
            'payload' => [
                'uptime_ms' => 42000,
                'data' => [
                    'slot' => 'primary',
                    'wifi_password' => 'nested-response-secret',
                    'ok' => true,
                ],
            ],
            'payload_hash' => hash('sha256', 'wifi-resp'),
            'boot_id' => (string) Str::uuid(),
            'sequence' => 9,
            'connection_seq' => 2,
            'occurred_at' => '2026-12-22 01:00:05.700',
            'received_at' => '2026-12-22 01:00:05.789',
        ]);

        $this->actingAs($superadmin)
            ->get('/audit/commands?id='.$wifiId)
            ->assertOk()
            ->assertSee('Audit perintah &amp; alarm', false)
            ->assertSee($wifiId)
            ->assertSee('OutletWifi')
            ->assertSee('[REDACTED]')
            ->assertDontSee('super-secret-wifi-pass')
            ->assertDontSee('secret-download-token')
            ->assertDontSee('https://private.example.test')
            ->assertDontSee('never-expose-wire-payload')
            ->assertDontSee('nested-response-secret')
            ->assertSee('22-12-2026 08:00:00.123 WIB')
            ->assertSee('22-12-2026 08:00:05.789 WIB');

        // 2. Trace a scheduled measurement.start command with schedule_run, measurement, samples, messages, and audit log.
        $schedule = Schedule::create([
            'owner_id' => $owner->id,
            'device_id' => $device->id,
            'cron_rule' => '0 9 * * *',
            'timezone' => 'Asia/Jakarta',
            'measurement_options' => ['timeout_ms' => 120000, 'emit_samples' => false],
            'enabled' => true,
            'next_run_at' => '2026-12-23 02:00:00',
        ]);
        $cmdId = (string) Str::uuid();
        $bootId = (string) Str::uuid();

        DeviceCommand::create([
            'message_id' => $cmdId,
            'device_id' => $device->id,
            'name' => 'measurement.start',
            'payload' => [
                'message_id' => $cmdId,
                'name' => 'measurement.start',
                'data' => ['trigger' => 'schedule', 'timeout_ms' => 120000, 'emit_samples' => false],
            ],
            'wire_payload' => '{}',
            'payload_hash' => hash('sha256', 'meas-req'),
            'idempotency_key' => 'schedule:'.$schedule->id.':1797901200',
            'status' => 'completed',
            'issued_at' => '2026-12-22 02:00:00.100',
            'expires_at' => '2026-12-22 02:02:00.100',
            'published_at' => '2026-12-22 02:00:00.350',
            'accepted_at' => '2026-12-22 02:00:00.600',
            'terminal_at' => '2026-12-22 02:00:42.600',
            'actor_type' => 'schedule',
            'actor_id' => $schedule->id,
        ]);

        ScheduleRun::create([
            'schedule_id' => $schedule->id,
            'scheduled_for' => '2026-12-22 02:00:00',
            'command_id' => $cmdId,
            'status' => 'created',
        ]);

        Measurement::create([
            'id' => $cmdId,
            'device_id' => $device->id,
            'owner_id' => $owner->id,
            'outlet_id' => $outlet->id,
            'status' => 'completed',
            'quality' => 'stable',
            'trigger' => 'schedule',
            'nitrogen_percent_calculated' => 97.5,
            'oxygen_calibrated_percent' => 2.5,
            'sample_count' => 3,
            'completed_at' => '2026-12-22 02:00:42',
        ]);

        foreach ([1, 2, 3] as $idx) {
            DB::table('measurement_samples')->insert([
                'measurement_id' => $cmdId,
                'sample_index' => $idx,
                'occurred_at' => '2026-12-22 02:00:1'.$idx,
                'oxygen_raw_percent' => 2.4,
                'oxygen_calibrated_percent' => 2.5,
                'pp_o2_mbar' => 24.0,
                'pressure_mbar' => 960.0,
                'temperature_celsius' => 34.0,
                'stable_now' => true,
            ]);
        }

        DeviceMessage::create([
            'device_id' => $device->id,
            'message_id' => $cmdId,
            'topic_kind' => 'response',
            'message_stage' => 'accepted',
            'name' => 'measurement.start',
            'status' => 'accepted',
            'payload' => ['uptime_ms' => 123456, 'data' => []],
            'payload_hash' => hash('sha256', 'meas-acc'),
            'boot_id' => $bootId,
            'sequence' => 10,
            'connection_seq' => 3,
            'occurred_at' => '2026-12-22 02:00:00.590',
            'received_at' => '2026-12-22 02:00:00.600',
        ]);

        DeviceMessage::create([
            'device_id' => $device->id,
            'message_id' => $cmdId,
            'topic_kind' => 'response',
            'message_stage' => 'terminal',
            'name' => 'measurement.start',
            'status' => 'completed',
            'payload' => ['uptime_ms' => 165456, 'data' => ['nitrogen_percent_calculated' => 97.5]],
            'payload_hash' => hash('sha256', 'meas-term'),
            'boot_id' => $bootId,
            'sequence' => 11,
            'connection_seq' => 3,
            'occurred_at' => '2026-12-22 02:00:42.590',
            'received_at' => '2026-12-22 02:00:42.600',
        ]);

        DB::table('audit_logs')->insert([
            'actor_type' => 'system',
            'actor_id' => null,
            'owner_id' => $owner->id,
            'device_id' => $device->id,
            'action' => 'command.reconciled',
            'entity_type' => 'device_command',
            'entity_id' => $cmdId,
            'after' => json_encode(['status' => 'completed', 'password' => 'hidden-audit-pass']),
            'created_at' => '2026-12-22 02:00:43',
        ]);

        $this->get('/audit/commands?id='.$cmdId)
            ->assertOk()
            ->assertSee('Nitrogen Uji SPBU')
            ->assertSee('489d312fa224')
            ->assertSee('Jadwal otomatis')
            ->assertSee('22-12-2026 09:00:00.100 WIB')
            ->assertSee('22-12-2026 09:00:42.600 WIB')
            ->assertSee('97.5000 %')
            ->assertSee('3 sampel')
            ->assertSee($bootId)
            ->assertSee('123,456 ms')
            ->assertSee('Respons &amp; pesan perangkat (2)', false)
            ->assertSee('command.reconciled')
            ->assertDontSee('hidden-audit-pass');

        $this->assertDatabaseCount('device_commands', 2);
        Queue::assertNothingPushed();
    }

    public function test_audit_lookup_respects_permission_and_owner_and_device_scope(): void
    {
        $ownerA = Owner::create(['code' => 'owner-a', 'name' => 'Owner A', 'status' => 'active']);
        $ownerB = Owner::create(['code' => 'owner-b', 'name' => 'Owner B', 'status' => 'active']);
        $devA1 = Device::factory()->create(['name' => 'Device A1', 'hardware_id' => 'aa0000000001', 'current_owner_id' => $ownerA->id]);
        $devA2 = Device::factory()->create(['name' => 'Device A2 Hidden', 'hardware_id' => 'aa0000000002', 'current_owner_id' => $ownerA->id]);
        $devB1 = Device::factory()->create(['name' => 'Device B1 Outside', 'hardware_id' => 'bb0000000001', 'current_owner_id' => $ownerB->id]);

        $cmdA1 = $this->createRawCommand($devA1, 'sensor.read', 'completed');
        $cmdA2 = $this->createRawCommand($devA2, 'sensor.read', 'completed');
        $cmdB1 = $this->createRawCommand($devB1, 'sensor.read', 'completed');

        // Viewer cannot access /audit/commands and does not see sidebar link.
        $viewer = $this->userWithRole('viewer', $ownerA, 'viewer-audit@example.test');
        $this->actingAs($viewer)->get('/')->assertOk()->assertDontSee('/audit/commands');
        $this->get('/audit/commands')->assertForbidden();

        // Owner-scoped auditor restricted to devA1 only.
        $roleId = DB::table('roles')->insertGetId(['name' => 'owner-auditor', 'scope_type' => 'owner']);
        foreach (['devices.view', 'audit.view'] as $permKey) {
            DB::table('role_permissions')->insert([
                'role_id' => $roleId,
                'permission_id' => DB::table('permissions')->where('key', $permKey)->value('id'),
            ]);
        }
        $auditor = $this->userWithRole('owner-auditor', $ownerA, 'owner-auditor@example.test');
        $auditor->devices()->attach($devA1->id);

        $this->actingAs($auditor)->get('/')->assertOk()->assertSee('Audit perintah');

        $this->get('/audit/commands?id='.$cmdA1->message_id)
            ->assertOk()
            ->assertSee('Device A1')
            ->assertSee($cmdA1->message_id)
            ->assertDontSee('Device A2 Hidden')
            ->assertDontSee('Device B1 Outside')
            ->assertDontSee($cmdA2->message_id)
            ->assertDontSee($cmdB1->message_id);

        // Excluded by device scope and outside owner both return generic not-found notice without leaking.
        foreach ([$cmdA2->message_id, $cmdB1->message_id] as $forbiddenId) {
            $this->get('/audit/commands?id='.$forbiddenId)
                ->assertOk()
                ->assertSee('ID perintah atau ID alarm tidak ditemukan dalam cakupan akses Anda.')
                ->assertDontSee('Device A2 Hidden')
                ->assertDontSee('Device B1 Outside');
        }
    }

    public function test_invalid_and_unknown_uuids_and_unencrypted_raw_payloads_render_safely(): void
    {
        $owner = Owner::create(['code' => 'raw-owner', 'name' => 'Raw Owner', 'status' => 'active']);
        $device = Device::factory()->create(['name' => 'Raw Device', 'current_owner_id' => $owner->id]);
        $rawId = (string) Str::uuid();
        DB::table('device_commands')->insert([
            'message_id' => $rawId,
            'device_id' => $device->id,
            'name' => 'device.ping',
            'payload' => json_encode(['message_id' => $rawId, 'name' => 'device.ping', 'data' => new \stdClass()]),
            'wire_payload' => '{}',
            'payload_hash' => str_repeat('a', 64),
            'status' => 'expired',
            'issued_at' => '2026-12-22 03:00:00',
            'expires_at' => '2026-12-22 03:01:00',
            'actor_type' => 'system',
            'created_at' => '2026-12-22 03:00:00',
            'updated_at' => '2026-12-22 03:01:00',
        ]);

        $superadmin = $this->userWithRole('superadmin', email: 'raw-super@example.test');
        $this->actingAs($superadmin);

        $this->get('/audit/commands?id=not-a-uuid')
            ->assertOk()
            ->assertSee('Format ID tidak valid.');

        $this->get('/audit/commands?id='.(string) Str::uuid())
            ->assertOk()
            ->assertSee('ID perintah atau ID alarm tidak ditemukan dalam cakupan akses Anda.');

        $this->get('/audit/commands?id='.$rawId)
            ->assertOk()
            ->assertSee('Raw Device')
            ->assertSee('"data": {}')
            ->assertSee('Belum ada pesan respons dari perangkat untuk ID perintah ini');
    }

    public function test_sidebar_search_resolves_command_uuid_only_for_authorized_audit_view_users(): void
    {
        $owner = Owner::create(['code' => 'search-cmd-owner', 'name' => 'Search Cmd Owner', 'status' => 'active']);
        $outside = Owner::create(['code' => 'search-cmd-outside', 'name' => 'Outside Owner', 'status' => 'active']);
        $device = Device::factory()->create(['name' => 'Nitrogen Search Cmd', 'current_owner_id' => $owner->id]);
        $command = $this->createRawCommand($device, 'sensor.read', 'failed', 'SENSOR_FRAME_TIMEOUT');

        $superadmin = $this->userWithRole('superadmin', email: 'search-super@example.test');
        $this->actingAs($superadmin)
            ->getJson('/dashboard-search?q='.$command->message_id)
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.kind', 'command')
            ->assertJsonPath('data.0.url', route('audit.commands', ['id' => $command->message_id]));

        // Viewer (devices.view without audit.view) receives empty result for command UUID.
        $viewer = $this->userWithRole('viewer', $owner, 'search-viewer@example.test');
        $this->actingAs($viewer)
            ->getJson('/dashboard-search?q='.$command->message_id)
            ->assertOk()
            ->assertJsonCount(0, 'data');

        // Outside owner auditor receives empty result.
        $roleId = DB::table('roles')->insertGetId(['name' => 'outside-auditor', 'scope_type' => 'owner']);
        DB::table('role_permissions')->insert([
            'role_id' => $roleId,
            'permission_id' => DB::table('permissions')->where('key', 'audit.view')->value('id'),
        ]);
        $outsideAuditor = $this->userWithRole('outside-auditor', $outside, 'outside-auditor@example.test');
        $this->actingAs($outsideAuditor)
            ->getJson('/dashboard-search?q='.$command->message_id)
            ->assertOk()
            ->assertJsonCount(0, 'data');
    }

    public function test_schedules_page_renders_execution_history_with_local_time_and_scoped_audit_links(): void
    {
        $owner = Owner::create(['code' => 'sched-owner', 'name' => 'Sched Owner', 'status' => 'active']);
        $outside = Owner::create(['code' => 'sched-outside', 'name' => 'Sched Outside', 'status' => 'active']);
        $devA = Device::factory()->create(['name' => 'Mesin Jadwal A', 'hardware_id' => '112233445566', 'current_owner_id' => $owner->id]);
        $devB = Device::factory()->create(['name' => 'Mesin Luar B', 'hardware_id' => '665544332211', 'current_owner_id' => $outside->id]);

        $schedA = Schedule::create([
            'owner_id' => $owner->id,
            'device_id' => $devA->id,
            'cron_rule' => '0 9 * * *',
            'timezone' => 'Asia/Jakarta',
            'measurement_options' => ['timeout_ms' => 120000, 'emit_samples' => false],
            'enabled' => true,
            'next_run_at' => '2026-12-23 02:00:00',
        ]);
        $schedB = Schedule::create([
            'owner_id' => $outside->id,
            'device_id' => $devB->id,
            'cron_rule' => '0 10 * * *',
            'timezone' => 'Asia/Jakarta',
            'measurement_options' => ['timeout_ms' => 120000, 'emit_samples' => false],
            'enabled' => true,
            'next_run_at' => '2026-12-23 03:00:00',
        ]);

        // Run 1: failed before command dispatch (e.g. device active error/busy/offline).
        ScheduleRun::create([
            'schedule_id' => $schedA->id,
            'scheduled_for' => '2026-12-22 02:00:00',
            'command_id' => null,
            'status' => 'failed',
        ]);

        // Run 2: created command that completed with stable measurement.
        $cmdA = $this->createRawCommand($devA, 'measurement.start', 'completed');
        Measurement::create([
            'id' => $cmdA->message_id,
            'device_id' => $devA->id,
            'owner_id' => $owner->id,
            'outlet_id' => Outlet::create(['owner_id' => $owner->id, 'code' => 'o-a', 'name' => 'Outlet A'])->id,
            'status' => 'completed',
            'quality' => 'stable',
            'trigger' => 'schedule',
            'nitrogen_percent_calculated' => 98.1234,
            'completed_at' => '2026-12-22 01:00:45',
        ]);
        ScheduleRun::create([
            'schedule_id' => $schedA->id,
            'scheduled_for' => '2026-12-22 01:00:00',
            'command_id' => $cmdA->message_id,
            'status' => 'created',
        ]);

        // Outside schedule run (must never leak to owner_admin of owner A).
        $cmdB = $this->createRawCommand($devB, 'measurement.start', 'failed', 'DEVICE_BUSY');
        ScheduleRun::create([
            'schedule_id' => $schedB->id,
            'scheduled_for' => '2026-12-22 03:00:00',
            'command_id' => $cmdB->message_id,
            'status' => 'created',
        ]);

        // Superadmin sees execution history, WIB times (never raw UTC), failed notice, stable N2, and Audit link.
        $superadmin = $this->userWithRole('superadmin', email: 'sched-super@example.test');
        $this->actingAs($superadmin)
            ->get('/schedules')
            ->assertOk()
            ->assertSee('Riwayat eksekusi jadwal')
            ->assertSee('22-12-2026 09:00:00 WIB')
            ->assertDontSee('2026-12-22 02:00:00')
            ->assertSee('Tidak dikirim — perangkat sedang gangguan aktif, sibuk, atau offline saat jadwal jatuh tempo.')
            ->assertSee('98.1234 %')
            ->assertSee(route('audit.commands', ['id' => $cmdA->message_id]));

        // Owner admin (has schedules.view, no audit.view) sees Owner A runs ONLY and NO Audit link.
        $ownerAdmin = $this->userWithRole('owner_admin', $owner, 'sched-owner@example.test');
        $this->actingAs($ownerAdmin)
            ->get('/schedules')
            ->assertOk()
            ->assertSee('Mesin Jadwal A')
            ->assertSee('22-12-2026 09:00:00 WIB')
            ->assertDontSee('Mesin Luar B')
            ->assertDontSee($cmdB->message_id)
            ->assertDontSee('/audit/commands');
    }

    private function createRawCommand(Device $device, string $name, string $status, ?string $errorCode = null): DeviceCommand
    {
        $id = (string) Str::uuid();
        DB::table('device_commands')->insert([
            'message_id' => $id,
            'device_id' => $device->id,
            'name' => $name,
            'payload' => json_encode(['message_id' => $id, 'name' => $name, 'data' => new \stdClass()]),
            'wire_payload' => '{}',
            'payload_hash' => str_repeat('a', 64),
            'status' => $status,
            'error_code' => $errorCode,
            'issued_at' => now('UTC')->subMinute(),
            'expires_at' => now('UTC')->addMinute(),
            'terminal_at' => in_array($status, ['completed', 'failed', 'rejected', 'expired', 'terminal_timeout'], true) ? now('UTC') : null,
            'actor_type' => 'system',
            'created_at' => now('UTC'),
            'updated_at' => now('UTC'),
        ]);

        return DeviceCommand::query()->findOrFail($id);
    }

    private function userWithRole(string $role, ?Owner $owner = null, string $email = 'audit-test@example.test'): User
    {
        $user = User::create([
            'name' => 'Audit test user',
            'email' => $email,
            'password' => 'test-only-password',
            'status' => 'active',
            'must_change_password' => false,
        ]);
        if ($owner !== null) {
            $user->owners()->syncWithoutDetaching([$owner->id]);
        }
        DB::table('user_roles')->insert([
            'user_id' => $user->id,
            'role_id' => DB::table('roles')->where('name', $role)->value('id'),
            'owner_id' => $owner?->id,
        ]);

        return $user;
    }
}

