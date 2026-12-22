<?php

namespace Tests\Feature;

use App\Domain\Fleet\Device;
use App\Domain\Identity\User;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\DeviceMessage;
use App\Domain\Tenancy\Outlet;
use App\Domain\Tenancy\Owner;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestCase;

class AlarmAuditLookupTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->seed();
        Queue::fake();
    }

    public function test_superadmin_can_audit_alarm_evidence_with_parsed_raw_frame_and_reset_command(): void
    {
        $owner = Owner::create(['code' => 'alarm-owner', 'name' => 'PT Uji Alarm', 'status' => 'active']);
        $outlet = Outlet::create(['owner_id' => $owner->id, 'code' => 'alarm-outlet', 'name' => 'SPBU Audit Alarm']);
        $device = Device::factory()->create([
            'name' => 'Nitrogen Audit Alarm',
            'hardware_id' => '489d312fa224',
            'current_owner_id' => $owner->id,
            'current_outlet_id' => $outlet->id,
        ]);
        $bootId = (string) Str::uuid();
        $device->state()->create(['boot_id' => $bootId, 'online_status' => 'online', 'fsm' => 'idle']);

        $superadmin = $this->userWithRole('superadmin', email: 'alarm-super@example.test');
        $alarmId = (string) Str::uuid();

        DB::table('device_alarms')->insert([
            'alarm_id' => $alarmId,
            'device_id' => $device->id,
            'code' => 'SENSOR_FRAME_TIMEOUT',
            'severity' => 'error',
            'message' => 'Tiga frame LuminOx berturut-turut tidak valid.',
            'details' => json_encode(['consecutive_count' => 3, 'frame_timeout_ms' => 2500, 'last_frame_age_ms' => 0]),
            'raised_at' => '2026-12-22 02:15:30',
            'cleared_at' => '2026-12-22 02:28:30',
            'latched' => false,
            'created_at' => '2026-12-22 02:15:30',
            'updated_at' => '2026-12-22 02:28:30',
        ]);

        // Initial sensor error & alarm raised.
        DeviceMessage::create([
            'device_id' => $device->id,
            'message_id' => (string) Str::uuid(),
            'topic_kind' => 'event',
            'message_stage' => 'event',
            'name' => 'sensor.error',
            'boot_id' => $bootId,
            'sequence' => 101,
            'connection_seq' => 1,
            'payload' => ['uptime_ms' => 7000000, 'data' => [
                'code' => 'LUMINOX_VALUE_OUT_OF_RANGE',
                'consecutive_count' => 3,
                'raw_frame' => 'O 0184.0 T +45.1 P 0955 % 019.26 e 0000',
            ]],
            'payload_hash' => hash('sha256', 'sensor-err-1'),
            'occurred_at' => '2026-12-22 02:15:29.500',
            'received_at' => '2026-12-22 02:15:29.700',
        ]);

        DeviceMessage::create([
            'device_id' => $device->id,
            'message_id' => (string) Str::uuid(),
            'topic_kind' => 'event',
            'message_stage' => 'event',
            'name' => 'alarm.raised',
            'boot_id' => $bootId,
            'sequence' => 102,
            'connection_seq' => 1,
            'payload' => ['uptime_ms' => 7000500, 'data' => [
                'alarm_id' => $alarmId,
                'code' => 'SENSOR_FRAME_TIMEOUT',
                'severity' => 'error',
                'latched' => true,
                'details' => ['consecutive_count' => 3],
            ]],
            'payload_hash' => hash('sha256', 'alarm-raised-1'),
            'occurred_at' => '2026-12-22 02:15:30.000',
            'received_at' => '2026-12-22 02:15:30.120',
        ]);

        DeviceMessage::create([
            'device_id' => $device->id,
            'message_id' => (string) Str::uuid(),
            'topic_kind' => 'event',
            'message_stage' => 'event',
            'name' => 'fsm.changed',
            'boot_id' => $bootId,
            'sequence' => 103,
            'connection_seq' => 1,
            'payload' => ['uptime_ms' => 7000600, 'data' => [
                'from' => 'idle',
                'to' => 'error',
                'reason' => 'sensor_frame_timeout',
            ]],
            'payload_hash' => hash('sha256', 'fsm-err'),
            'occurred_at' => '2026-12-22 02:15:30.200',
            'received_at' => '2026-12-22 02:15:30.250',
        ]);

        // Second alarm.raised update (simulating repeated re-raise before reset).
        DeviceMessage::create([
            'device_id' => $device->id,
            'message_id' => (string) Str::uuid(),
            'topic_kind' => 'event',
            'message_stage' => 'event',
            'name' => 'alarm.raised',
            'boot_id' => $bootId,
            'sequence' => 104,
            'connection_seq' => 1,
            'payload' => ['uptime_ms' => 7010000, 'data' => [
                'alarm_id' => $alarmId,
                'code' => 'SENSOR_FRAME_TIMEOUT',
                'severity' => 'error',
                'latched' => true,
            ]],
            'payload_hash' => hash('sha256', 'alarm-raised-2'),
            'occurred_at' => '2026-12-22 02:15:40.000',
            'received_at' => '2026-12-22 02:15:40.100',
        ]);

        // Reset command & alarm.cleared.
        $resetId = (string) Str::uuid();
        DeviceCommand::create([
            'message_id' => $resetId,
            'device_id' => $device->id,
            'name' => 'fault.reset',
            'payload' => [
                'message_id' => $resetId,
                'name' => 'fault.reset',
                'data' => ['fault_codes' => ['SENSOR_FRAME_TIMEOUT'], 'reason' => 'Suhu kembali normal di bawah 45C'],
            ],
            'wire_payload' => '{}',
            'payload_hash' => hash('sha256', 'reset-cmd'),
            'status' => 'completed',
            'issued_at' => '2026-12-22 02:28:28.000',
            'expires_at' => '2026-12-22 02:29:28.000',
            'terminal_at' => '2026-12-22 02:28:30.200',
            'actor_type' => 'user',
            'actor_id' => $superadmin->id,
        ]);

        DeviceMessage::create([
            'device_id' => $device->id,
            'message_id' => (string) Str::uuid(),
            'topic_kind' => 'event',
            'message_stage' => 'event',
            'name' => 'alarm.cleared',
            'boot_id' => $bootId,
            'sequence' => 110,
            'connection_seq' => 1,
            'payload' => ['uptime_ms' => 7780000, 'data' => [
                'alarm_id' => $alarmId,
                'code' => 'SENSOR_FRAME_TIMEOUT',
                'clear_reason' => 'Manual sensor fault reset setelah sensor valid kembali.',
            ]],
            'payload_hash' => hash('sha256', 'alarm-cleared'),
            'occurred_at' => '2026-12-22 02:28:30.079',
            'received_at' => '2026-12-22 02:28:30.150',
        ]);

        $response = $this->actingAs($superadmin)
            ->get('/audit/commands?id='.$alarmId)
            ->assertOk();

        $response
            ->assertSee('Ringkasan alarm')
            ->assertSee($alarmId)
            ->assertSee('Pulih')
            ->assertSee('2 event')
            ->assertSee('Manual sensor fault reset setelah sensor valid kembali.')
            ->assertSee('Bukti pembacaan sensor')
            ->assertSee('LUMINOX_VALUE_OUT_OF_RANGE')
            ->assertSee('O 0184.0 T +45.1 P 0955 % 019.26 e 0000')
            ->assertSee('45.1 °C')
            ->assertSee('MELEWATI BATAS')
            ->assertSee('184.0 mbar')
            ->assertSee('955 mbar abs')
            ->assertSee('19.26 %')
            ->assertSee('0000')
            ->assertSee('NORMAL')
            ->assertSee($resetId)
            ->assertSee('Suhu kembali normal di bawah 45C')
            ->assertSee('Kronologi event &amp; payload perangkat (5)', false)
            ->assertSee('Lihat payload JSON')
            ->assertSee('22-12-2026 09:15:30.000 WIB')
            ->assertSee('22-12-2026 09:28:30.000 WIB');

        $this->assertDatabaseCount('device_commands', 1);
        Queue::assertNothingPushed();
    }

    public function test_alarm_audit_redacts_secrets_and_enforces_owner_and_device_scope(): void
    {
        $ownerA = Owner::create(['code' => 'alarm-a', 'name' => 'Owner A', 'status' => 'active']);
        $ownerB = Owner::create(['code' => 'alarm-b', 'name' => 'Owner B', 'status' => 'active']);
        $devA1 = Device::factory()->create(['name' => 'Alarm Dev A1', 'hardware_id' => 'aa1100000001', 'current_owner_id' => $ownerA->id]);
        $devA2 = Device::factory()->create(['name' => 'Alarm Dev A2 Hidden', 'hardware_id' => 'aa1100000002', 'current_owner_id' => $ownerA->id]);
        $devB1 = Device::factory()->create(['name' => 'Alarm Dev B1 Outside', 'hardware_id' => 'bb1100000001', 'current_owner_id' => $ownerB->id]);

        $alarmA1 = (string) Str::uuid();
        $alarmA2 = (string) Str::uuid();
        $alarmB1 = (string) Str::uuid();

        foreach ([[$alarmA1, $devA1], [$alarmA2, $devA2], [$alarmB1, $devB1]] as [$aid, $dev]) {
            DB::table('device_alarms')->insert([
                'alarm_id' => $aid,
                'device_id' => $dev->id,
                'code' => 'SENSOR_FRAME_TIMEOUT',
                'severity' => 'error',
                'message' => 'Alarm scoping test',
                'details' => json_encode(['password' => 'secret-detail-pass', 'token' => 'secret-detail-tok']),
                'raised_at' => now('UTC'),
                'latched' => true,
            ]);
        }

        DeviceMessage::create([
            'device_id' => $devA1->id,
            'message_id' => (string) Str::uuid(),
            'topic_kind' => 'event',
            'message_stage' => 'event',
            'name' => 'sensor.error',
            'payload' => ['uptime_ms' => 1000, 'data' => [
                'code' => 'LUMINOX_VALUE_OUT_OF_RANGE',
                'password' => 'secret-event-pass',
                'raw_frame' => 'O 0184.0 T +45.2 P 0956 % 019.20 e 0000',
            ]],
            'payload_hash' => hash('sha256', 'scope-sensor-err'),
            'occurred_at' => now('UTC'),
            'received_at' => now('UTC'),
        ]);

        // Viewer cannot open /audit/commands and does not see audit links.
        $viewer = $this->userWithRole('viewer', $ownerA, 'alarm-viewer@example.test');
        $this->actingAs($viewer)->get('/audit/commands?id='.$alarmA1)->assertForbidden();

        // Owner-scoped auditor restricted to devA1 only.
        $roleId = DB::table('roles')->insertGetId(['name' => 'alarm-auditor', 'scope_type' => 'owner']);
        foreach (['devices.view', 'alarms.view', 'audit.view'] as $permKey) {
            DB::table('role_permissions')->insert([
                'role_id' => $roleId,
                'permission_id' => DB::table('permissions')->where('key', $permKey)->value('id'),
            ]);
        }
        $auditor = $this->userWithRole('alarm-auditor', $ownerA, 'alarm-auditor@example.test');
        $auditor->devices()->attach($devA1->id);

        $this->actingAs($auditor)
            ->get('/audit/commands?id='.$alarmA1)
            ->assertOk()
            ->assertSee('Alarm Dev A1')
            ->assertSee('[REDACTED]')
            ->assertDontSee('secret-detail-pass')
            ->assertDontSee('secret-detail-tok')
            ->assertDontSee('secret-event-pass')
            ->assertDontSee('Alarm Dev A2 Hidden')
            ->assertDontSee('Alarm Dev B1 Outside');

        foreach ([$alarmA2, $alarmB1] as $forbiddenAlarm) {
            $this->get('/audit/commands?id='.$forbiddenAlarm)
                ->assertOk()
                ->assertSee('ID perintah atau ID alarm tidak ditemukan dalam cakupan akses Anda.')
                ->assertDontSee('Alarm Dev A2 Hidden')
                ->assertDontSee('Alarm Dev B1 Outside');
        }
    }

    public function test_sidebar_search_resolves_alarm_uuid_only_for_authorized_audit_view_users(): void
    {
        $owner = Owner::create(['code' => 'search-alarm-owner', 'name' => 'Search Alarm Owner', 'status' => 'active']);
        $outside = Owner::create(['code' => 'search-alarm-outside', 'name' => 'Search Alarm Outside', 'status' => 'active']);
        $device = Device::factory()->create(['name' => 'Nitrogen Search Alarm', 'current_owner_id' => $owner->id]);

        $alarmId = (string) Str::uuid();
        DB::table('device_alarms')->insert([
            'alarm_id' => $alarmId,
            'device_id' => $device->id,
            'code' => 'SENSOR_FRAME_TIMEOUT',
            'severity' => 'error',
            'raised_at' => now('UTC'),
            'latched' => true,
        ]);

        $superadmin = $this->userWithRole('superadmin', email: 'search-alarm-super@example.test');
        $this->actingAs($superadmin)
            ->getJson('/dashboard-search?q='.$alarmId)
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.kind', 'alarm')
            ->assertJsonPath('data.0.url', route('audit.commands', ['id' => $alarmId]));

        $viewer = $this->userWithRole('viewer', $owner, 'search-alarm-viewer@example.test');
        $this->actingAs($viewer)
            ->getJson('/dashboard-search?q='.$alarmId)
            ->assertOk()
            ->assertJsonCount(0, 'data');

        $roleId = DB::table('roles')->insertGetId(['name' => 'outside-alarm-auditor', 'scope_type' => 'owner']);
        DB::table('role_permissions')->insert([
            'role_id' => $roleId,
            'permission_id' => DB::table('permissions')->where('key', 'audit.view')->value('id'),
        ]);
        $outsideAuditor = $this->userWithRole('outside-alarm-auditor', $outside, 'outside-alarm-auditor@example.test');
        $this->actingAs($outsideAuditor)
            ->getJson('/dashboard-search?q='.$alarmId)
            ->assertOk()
            ->assertJsonCount(0, 'data');
    }

    public function test_one_click_audit_links_appear_only_for_audit_view_without_leaking_raw_frames(): void
    {
        $owner = Owner::create(['code' => 'links-owner', 'name' => 'Links Owner', 'status' => 'active']);
        $device = Device::factory()->create(['name' => 'Mesin Link Audit', 'current_owner_id' => $owner->id]);
        $bootId = (string) Str::uuid();
        $device->state()->create(['boot_id' => $bootId, 'online_status' => 'online', 'fsm' => 'error']);

        $alarmId = (string) Str::uuid();
        DB::table('device_alarms')->insert([
            'alarm_id' => $alarmId,
            'device_id' => $device->id,
            'code' => 'SENSOR_FRAME_TIMEOUT',
            'severity' => 'error',
            'raised_at' => now('UTC'),
            'latched' => true,
        ]);

        DeviceMessage::create([
            'device_id' => $device->id,
            'message_id' => (string) Str::uuid(),
            'topic_kind' => 'event',
            'message_stage' => 'event',
            'name' => 'sensor.error',
            'boot_id' => $bootId,
            'sequence' => 5,
            'payload' => ['uptime_ms' => 5000, 'data' => [
                'code' => 'LUMINOX_VALUE_OUT_OF_RANGE',
                'raw_frame' => 'O 0184.0 T +45.1 P 0955 % 019.26 e 0000',
            ]],
            'payload_hash' => hash('sha256', 'link-err'),
            'occurred_at' => now('UTC'),
            'received_at' => now('UTC'),
        ]);

        $expectedAuditUrl = route('audit.commands', ['id' => $alarmId]);

        // Superadmin sees 1-click audit links across operator alarm views without leaking raw frames or vendor names there.
        $superadmin = $this->userWithRole('superadmin', email: 'links-super@example.test');
        $this->actingAs($superadmin);

        $this->get('/devices/'.$device->id.'?section=safety')
            ->assertOk()
            ->assertSee($expectedAuditUrl)
            ->assertDontSee('LuminOx')
            ->assertDontSee('O 0184.0');

        $this->get('/devices/'.$device->id.'?section=history')
            ->assertOk()
            ->assertSee($expectedAuditUrl)
            ->assertDontSee('LuminOx')
            ->assertDontSee('O 0184.0');

        $detail = $this->getJson('/devices/'.$device->id.'?section=history&activity_kind=alarm&activity_detail='.$alarmId)
            ->assertOk()
            ->json('html');
        self::assertStringContainsString($expectedAuditUrl, $detail);
        self::assertStringNotContainsString('LuminOx', $detail);
        self::assertStringNotContainsString('O 0184.0', $detail);

        $this->get('/monitoring')
            ->assertOk()
            ->assertSee($expectedAuditUrl);

        // Viewer never sees Audit links on alarm views.
        $viewer = $this->userWithRole('viewer', $owner, 'links-viewer@example.test');
        $this->actingAs($viewer);

        $this->get('/devices/'.$device->id.'?section=safety')
            ->assertOk()
            ->assertDontSee('/audit/commands');

        $this->get('/devices/'.$device->id.'?section=history')
            ->assertOk()
            ->assertDontSee('/audit/commands');

        $viewerDetail = $this->getJson('/devices/'.$device->id.'?section=history&activity_kind=alarm&activity_detail='.$alarmId)
            ->assertOk()
            ->json('html');
        self::assertStringNotContainsString('/audit/commands', $viewerDetail);
    }

    private function userWithRole(string $role, ?Owner $owner = null, string $email = 'alarm-audit@example.test'): User
    {
        $user = User::create([
            'name' => 'Alarm audit user',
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

