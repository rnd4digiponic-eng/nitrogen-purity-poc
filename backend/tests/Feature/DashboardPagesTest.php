<?php

namespace Tests\Feature;

use App\Domain\Fleet\Device;
use App\Domain\Identity\User;
use App\Domain\Tenancy\Outlet;
use App\Domain\Tenancy\Owner;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class DashboardPagesTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->seed();
    }

    public function test_superadmin_can_render_access_with_owner_and_outlet_choices(): void
    {
        $owner = $this->owner('access-owner');
        $outlet = Outlet::create(['owner_id' => $owner->id, 'code' => 'outlet', 'name' => 'Access outlet']);

        $this->actingAs($this->userWithRole('superadmin'))
            ->get('/access')->assertOk()->assertSee($owner->name)->assertSee($outlet->name)
            ->assertSee('Tambah pengguna')->assertSee('Tambah integrasi POS')->assertSee('Tambah peran khusus');
    }

    public function test_owner_manager_only_sees_choices_for_owners_they_can_manage(): void
    {
        $allowed = $this->owner('allowed-owner');
        $readonly = $this->owner('readonly-owner');
        $outside = $this->owner('outside-owner');
        foreach ([$allowed, $readonly, $outside] as $owner) {
            Outlet::create(['owner_id' => $owner->id, 'code' => 'outlet', 'name' => $owner->name.' outlet']);
        }
        $manager = $this->userWithRole('owner_admin', $allowed);
        $this->grantRole($manager, 'viewer', $readonly);

        $this->actingAs($manager)->get('/access')->assertOk()
            ->assertSee($allowed->name.' outlet')
            ->assertDontSee('value="'.$readonly->id.'"', false)
            ->assertDontSee($readonly->name.' outlet')
            ->assertDontSee($outside->name)->assertDontSee('Tambah peran khusus');
    }

    public function test_viewer_cannot_open_access(): void
    {
        $this->actingAs($this->userWithRole('viewer', $this->owner('viewer-owner')))
            ->get('/access')->assertForbidden();
    }

    public function test_guest_is_redirected_to_login(): void
    {
        $this->get('/access')->assertRedirect('/login');
    }

    public function test_viewer_navigation_hides_management_and_registration(): void
    {
        $this->actingAs($this->userWithRole('viewer', $this->owner('viewer-owner')))
            ->get('/')->assertOk()->assertSee('aria-label="Navigasi utama"', false)
            ->assertSee('Riwayat pengukuran')->assertDontSee('Pengguna &amp; akses', false)
            ->assertDontSee('Daftarkan perangkat')->assertDontSee('Owner &amp; outlet', false);
    }

    public function test_human_roles_do_not_receive_pos_permission_and_cannot_select_it(): void
    {
        $user = $this->userWithRole('superadmin');
        self::assertFalse($user->hasPermission('pos.measurements.read'));
        $this->actingAs($user)->postJson('/api/v1/roles', [
            'name' => 'invalid-human-role', 'scope_type' => 'owner',
            'permission_keys' => ['pos.measurements.read'],
        ])->assertUnprocessable();
        $this->assertDatabaseMissing('roles', ['name' => 'invalid-human-role']);
        $this->postJson('/api/v1/roles', [
            'name' => 'measurement-viewer', 'scope_type' => 'owner',
            'permission_keys' => ['devices.view', 'measurements.view'],
        ])->assertCreated();
    }

    public function test_registration_stores_assignment_without_sending_commands(): void
    {
        $owner = $this->owner('registration-owner');
        $outlet = Outlet::create(['owner_id' => $owner->id, 'code' => 'outlet', 'name' => 'Registration outlet']);
        $this->actingAs($this->userWithRole('superadmin'))->postJson('/api/v1/devices', [
            'name' => 'Simulated dashboard device', 'hardware_id' => '020000000099',
            'owner_id' => $owner->id, 'outlet_id' => $outlet->id,
        ])->assertCreated();
        $this->assertDatabaseHas('devices', ['hardware_id' => '020000000099', 'current_outlet_id' => $outlet->id]);
        $this->assertDatabaseCount('device_assignments', 1);
        $this->assertDatabaseCount('device_commands', 0);
        $this->assertDatabaseCount('jobs', 0);
    }

    public function test_owner_manager_cannot_register_global_hardware(): void
    {
        $this->actingAs($this->userWithRole('owner_admin', $this->owner('managed-owner')))
            ->postJson('/api/v1/devices', ['name' => 'Blocked', 'hardware_id' => '020000000099'])->assertForbidden();
        $this->assertDatabaseCount('devices', 0);
    }

    public function test_monitoring_reads_the_configured_queue_instead_of_database_jobs(): void
    {
        config(['queue.default' => 'redis', 'queue.connections.redis.queue' => 'dashboard']);
        $connection = \Mockery::mock();
        $connection->shouldReceive('size')->once()->with('dashboard')->andReturn(7);
        Queue::shouldReceive('connection')->once()->with('redis')->andReturn($connection);
        $this->actingAs($this->userWithRole('superadmin'))->get('/monitoring')->assertOk()
            ->assertViewHas('health', fn ($health) => $health['queue_depth'] === 7 && $health['queue_name'] === 'dashboard');
    }

    public function test_unknown_projection_does_not_claim_the_valve_is_closed(): void
    {
        $device = Device::factory()->create();
        $this->actingAs($this->userWithRole('superadmin'))->get('/devices/'.$device->id)
            ->assertOk()->assertSee('id="valve-state">Belum diketahui', false);
    }

    public function test_password_change_requirement_blocks_access(): void
    {
        $user = $this->userWithRole('superadmin');
        $user->update(['must_change_password' => true]);
        $this->actingAs($user)->get('/access')->assertStatus(409);
    }

    public function test_superadmin_can_render_main_pages_without_dispatching_device_commands(): void
    {
        $device = Device::factory()->create();
        $this->actingAs($this->userWithRole('superadmin'));
        foreach (['/', '/measurements', '/organizations', '/schedules', '/firmware', '/monitoring', '/devices/'.$device->id] as $path) {
            $this->get($path)->assertOk();
        }
        $this->assertDatabaseCount('device_commands', 0);
        $this->assertDatabaseCount('jobs', 0);
    }

    public function test_live_panels_are_read_only_and_do_not_expose_wifi_passwords(): void
    {
        $device = Device::factory()->create();
        DB::table('device_configs')->insert(['device_id'=>$device->id, 'revision'=>7, 'config'=>json_encode(['pressure'=>['trip_mbar'=>1150]]), 'hash'=>str_repeat('a',64), 'synced_at'=>now()]);
        DB::table('device_wifi_profiles')->insert(['device_id'=>$device->id, 'slot'=>'primary', 'enabled'=>true, 'ssid'=>\Illuminate\Support\Facades\Crypt::encryptString('test-ssid'), 'password'=>\Illuminate\Support\Facades\Crypt::encryptString('never-render-this-secret'), 'revision'=>2]);
        $this->actingAs($this->userWithRole('superadmin'));
        $this->getJson('/devices/'.$device->id.'?panels=1')->assertOk()->assertJsonPath('config',null)
            ->assertJsonStructure(['panels'=>['readings','history','status'], 'context'])->assertJsonMissingPath('panels.configuration')
            ->assertDontSee('never-render-this-secret');
        $this->getJson('/devices/'.$device->id.'?section=config&panels=1')->assertOk()->assertJsonPath('config.revision',7)
            ->assertJsonStructure(['panels'=>['configuration','status']])->assertDontSee('never-render-this-secret');
        $this->get('/devices/'.$device->id)->assertOk()->assertSee('Konfigurasi')->assertSee('Wi-Fi')
            ->assertDontSee('never-render-this-secret')->assertDontSee('GANTI_PASSWORD');
        $this->assertDatabaseCount('device_commands',0);
        $this->assertDatabaseCount('jobs',0);
    }

    public function test_panel_endpoint_rejects_devices_outside_owner_scope(): void
    {
        $allowed = $this->owner('allowed');
        $outside = $this->owner('outside');
        $device = Device::factory()->create(['current_owner_id'=>$outside->id]);
        $this->actingAs($this->userWithRole('viewer',$allowed))->getJson('/devices/'.$device->id.'?panels=1')->assertNotFound();
    }

    public function test_device_view_permission_does_not_expose_full_configuration(): void
    {
        $owner = $this->owner('read-only');
        $device = Device::factory()->create(['current_owner_id'=>$owner->id]);
        DB::table('device_configs')->insert(['device_id'=>$device->id, 'revision'=>8, 'config'=>json_encode(['sensor'=>['read_timeout_ms'=>4321]]), 'hash'=>str_repeat('b',64), 'synced_at'=>now()]);
        $role = DB::table('roles')->insertGetId(['name'=>'device-only','scope_type'=>'owner']);
        DB::table('role_permissions')->insert(['role_id'=>$role,'permission_id'=>DB::table('permissions')->where('key','devices.view')->value('id')]);
        $user = $this->userWithRole('device-only',$owner);
        $this->actingAs($user)->getJson('/devices/'.$device->id.'?panels=1')->assertOk()->assertJsonPath('config',null)->assertDontSee('4321');
        $this->get('/devices/'.$device->id)->assertOk()->assertDontSee('4321')->assertDontSee('id="config-editor"',false);
    }

    public function test_short_realtime_connection_returns_without_waiting_or_dispatching(): void
    {
        $this->actingAs($this->userWithRole('superadmin'));
        $response = $this->get('/api/v1/realtime/stream?once=1&after=0')->assertOk();
        $started = microtime(true);
        $content = $response->streamedContent();
        self::assertLessThan(2, microtime(true)-$started);
        self::assertStringContainsString('retry: 3000',$content);
        $this->assertDatabaseCount('device_commands',0);
    }

    public function test_dashboard_dates_and_live_panels_render_local_time_without_changing_storage(): void
    {
        $utc = '2026-10-08 17:19:00';
        $iso = '2026-10-08T17:19:00Z';
        $local = '09-10-2026 00:19:00 WIB';
        $owner = $this->owner('time-owner');
        $outlet = Outlet::create(['owner_id'=>$owner->id, 'code'=>'time', 'name'=>'Time outlet']);
        $device = Device::factory()->create(['current_owner_id'=>$owner->id, 'current_outlet_id'=>$outlet->id]);
        $user = $this->userWithRole('superadmin');
        $boot = (string) \Illuminate\Support\Str::uuid();
        $command = (string) \Illuminate\Support\Str::uuid();
        $device->state()->create(['boot_id'=>$boot, 'last_seen_at'=>$utc]);
        DB::table('device_commands')->insert(['message_id'=>$command, 'device_id'=>$device->id,
            'name'=>'device.snapshot.read', 'status'=>'completed', 'payload'=>'{}', 'wire_payload'=>'{}',
            'payload_hash'=>str_repeat('a',64), 'actor_type'=>'user', 'issued_at'=>$utc, 'expires_at'=>'2026-10-08 17:20:00']);
        \App\Domain\Messaging\DeviceMessage::create(['device_id'=>$device->id, 'message_id'=>$command,
            'name'=>'device.snapshot.read', 'topic_kind'=>'response', 'message_stage'=>'terminal', 'status'=>'completed',
            'payload'=>['uptime_ms'=>5000, 'data'=>['time'=>['last_ntp_sync_at'=>$iso]]],
            'payload_hash'=>str_repeat('b',64), 'boot_id'=>$boot, 'received_at'=>$utc]);
        $measurement = \App\Domain\Measurement\Measurement::create(['id'=>(string) \Illuminate\Support\Str::uuid(),
            'device_id'=>$device->id, 'owner_id'=>$owner->id, 'outlet_id'=>$outlet->id,
            'status'=>'completed', 'quality'=>'stable', 'trigger'=>'manual', 'completed_at'=>$utc,
            'nitrogen_percent_calculated'=>99.9, 'oxygen_calibrated_percent'=>0.1]);
        DB::table('device_configs')->insert(['device_id'=>$device->id, 'revision'=>1, 'config'=>'{}', 'hash'=>str_repeat('c',64), 'synced_at'=>$utc]);
        \App\Domain\Messaging\DeviceMessage::create(['device_id'=>$device->id, 'message_id'=>(string) \Illuminate\Support\Str::uuid(),
            'name'=>'config.read', 'topic_kind'=>'response', 'message_stage'=>'terminal', 'status'=>'completed',
            'payload'=>['data'=>['config_revision'=>1]], 'payload_hash'=>str_repeat('c',64), 'received_at'=>$utc]);
        DB::table('device_alarms')->insert(['alarm_id'=>(string) \Illuminate\Support\Str::uuid(),
            'device_id'=>$device->id, 'code'=>'TEST', 'severity'=>'warning', 'raised_at'=>$utc, 'cleared_at'=>$utc]);
        DB::table('audit_logs')->insert(['actor_type'=>'user', 'action'=>'test.time', 'entity_type'=>'device', 'created_at'=>$utc]);
        \Illuminate\Support\Facades\Cache::put('health:mqtt-worker', ['connected'=>true, 'last_loop_at'=>$iso]);
        \App\Domain\Scheduling\Schedule::create(['owner_id'=>$owner->id, 'device_id'=>$device->id,
            'cron_rule'=>'19 2 * * *', 'timezone'=>'Asia/Jayapura', 'measurement_options'=>[], 'next_run_at'=>$utc]);
        \App\Domain\Identity\ApiClient::create(['name'=>'Time client', 'token_prefix'=>'test',
            'token_hash'=>str_repeat('d',64), 'expires_at'=>$utc, 'last_used_at'=>$utc]);
        DB::table('firmware_files')->insert(['id'=>(string) \Illuminate\Support\Str::uuid(), 'version'=>'time-test',
            'environment'=>'local', 'filename'=>'test.bin', 'storage_disk'=>'local', 'storage_path'=>'test.bin',
            'size_bytes'=>1, 'sha256'=>str_repeat('e',64), 'uploaded_by'=>$user->id, 'created_at'=>$utc]);

        $this->actingAs($user);
        foreach (['/', '/monitoring', '/firmware', '/access', '/devices/'.$device->id] as $path) {
            $this->get($path)->assertOk()->assertSee($local)->assertDontSee($utc)->assertDontSee($iso);
        }
        $this->get('/measurements')->assertOk()->assertSee('09-10-2026 00:19:00.000 WIB')->assertDontSee($utc);
        $this->get('/schedules')->assertOk()->assertSee('09-10-2026 02:19:00 WIT')->assertDontSee($utc);
        $panels = $this->getJson('/devices/'.$device->id.'?panels=1&section=history')->assertOk()->json('panels');
        foreach ($panels as $html) {
            self::assertStringContainsString($local, $html);
            self::assertStringNotContainsString($utc, $html);
            self::assertStringNotContainsString($iso, $html);
        }
        self::assertSame($utc, $measurement->fresh()->completed_at->format('Y-m-d H:i:s'));
        self::assertSame($iso, \App\Domain\Messaging\DeviceMessage::firstOrFail()->payload['data']['time']['last_ntp_sync_at']);
        self::assertSame('UTC', config('app.timezone'));
        $this->assertDatabaseCount('device_commands', 1);
        $this->assertDatabaseCount('jobs', 0);
    }

    public function test_today_summary_uses_wib_midnight_with_exclusive_next_day_boundary(): void
    {
        $this->travelTo(\Carbon\CarbonImmutable::parse('2026-10-08T18:00:00Z'));
        $owner = $this->owner('day-owner');
        $outlet = Outlet::create(['owner_id'=>$owner->id, 'code'=>'day', 'name'=>'Day outlet']);
        $device = Device::factory()->create(['current_owner_id'=>$owner->id, 'current_outlet_id'=>$outlet->id]);
        foreach (['2026-10-08 16:59:59', '2026-10-08 17:00:00', '2026-10-09 16:59:59', '2026-10-09 17:00:00'] as $completed) {
            \App\Domain\Measurement\Measurement::create(['id'=>(string) \Illuminate\Support\Str::uuid(),
                'device_id'=>$device->id, 'owner_id'=>$owner->id, 'outlet_id'=>$outlet->id,
                'status'=>'completed', 'quality'=>'stable', 'trigger'=>'manual', 'completed_at'=>$completed]);
        }
        $this->actingAs($this->userWithRole('superadmin'))->get('/')->assertOk()
            ->assertViewHas('stats', fn ($stats) => $stats['measurements_today'] === 2)
            ->assertSee('Berdasarkan hari WIB');
    }

    public function test_device_sections_separate_tasks_and_deny_unauthorized_configuration(): void
    {
        Queue::fake();
        $owner = $this->owner('measurement-dashboard');
        $outlet = Outlet::create(['owner_id' => $owner->id, 'code' => 'measurement-dashboard', 'name' => 'Measurement dashboard']);
        $device=Device::factory()->create(['current_owner_id' => $owner->id, 'current_outlet_id' => $outlet->id]);
        $this->actingAs($this->userWithRole('superadmin'));
        foreach (['live','measurement','config','wifi','calibration','safety','history','ota'] as $section) {
            $this->get('/devices/'.$device->id.'?section='.$section)->assertOk()->assertSee('data-panel="status"',false);
        }
        $this->get('/devices/'.$device->id)->assertDontSee('data-kind="measurement"',false)->assertDontSee('id="config-editor"',false)
            ->assertSee('data-stream-card', false)->assertSee('Pesan terakhir')->assertDontSee('Pesan terakhir (WIB)');
        $this->get('/devices/'.$device->id.'?section=measurement')
            ->assertSee('data-kind="measurement"',false)
            ->assertDontSee('data-stream-card', false)
            ->assertSee('latest-measurement-card',false)
            ->assertSee('Belum ada siklus pengukuran yang tercatat',false);
        \App\Domain\Measurement\Measurement::create([
            'id'=>(string)\Illuminate\Support\Str::uuid(), 'device_id'=>$device->id,
            'owner_id'=>$owner->id, 'outlet_id'=>$outlet->id, 'trigger'=>'manual',
            'status'=>'completed', 'quality'=>'stable', 'nitrogen_percent_calculated'=>99.8521, 'oxygen_calibrated_percent'=>0.1479, 'sample_count'=>12, 'completed_at'=>now(),
        ]);
        $this->get('/devices/'.$device->id.'?section=measurement')
            ->assertSee('99.8521 %',false)
            ->assertSee('Selesai · Stabil',false)->assertDontSee('LuminOx')->assertDontSee('Kalkulasi resmi stabil V2.4');
        $this->get('/devices/'.$device->id.'?section=config')->assertSee('id="config-editor"',false)->assertDontSee('id="wifi-editor"',false);
        $this->get('/devices/'.$device->id.'?section=wifi')->assertSee('id="wifi-editor"',false)->assertDontSee('id="config-editor"',false);
        $this->get('/devices/'.$device->id.'?section=missing')->assertForbidden();
        $this->assertDatabaseCount('device_commands',0); $this->assertDatabaseCount('jobs',0);
    }

    public function test_reset_uses_only_active_latched_faults_and_is_allowed_in_error_without_operation(): void
    {
        Queue::fake(); $device=Device::factory()->create();
        $device->state()->create(['online_status'=>'online','fsm'=>'error']);
        foreach ([['PRESSURE_OVER_LIMIT',true,null],['PRESSURE_WARNING',false,null],['SENSOR_FRAME_TIMEOUT',true,now()]] as [$code,$latched,$cleared]) {
            DB::table('device_alarms')->insert(['alarm_id'=>(string)\Illuminate\Support\Str::uuid(), 'device_id'=>$device->id,
                'code'=>$code,'severity'=>'error','latched'=>$latched,'raised_at'=>now(),'cleared_at'=>$cleared]);
        }
        $this->actingAs($this->userWithRole('superadmin'));
        $this->getJson('/devices/'.$device->id.'?panels=1&section=safety')->assertOk()->assertJsonPath('context.faults',['PRESSURE_OVER_LIMIT']);
        $this->get('/devices/'.$device->id.'?section=safety')->assertSee('data-fault-code="PRESSURE_OVER_LIMIT"',false)
            ->assertDontSee('data-fault-code="PRESSURE_WARNING"',false)
            ->assertDontSee('data-fault-code="SENSOR_FRAME_TIMEOUT"',false)->assertDontSee('pisahkan koma');
        $this->postJson('/api/v1/devices/'.$device->id.'/faults/reset', ['data'=>['fault_codes'=>['PRESSURE_OVER_LIMIT'],'reason'=>'Physical checks completed'],'ttl_seconds'=>30], ['Idempotency-Key'=>(string)\Illuminate\Support\Str::uuid()])->assertSuccessful();
        $this->assertDatabaseHas('device_commands',['device_id'=>$device->id,'name'=>'fault.reset','status'=>'queued']);
        $this->postJson('/api/v1/devices/'.$device->id.'/faults/reset', ['data'=>['fault_codes'=>['PRESSURE_OVER_LIMIT'],'reason'=>'Physical checks completed'],'ttl_seconds'=>30], ['Idempotency-Key'=>(string)\Illuminate\Support\Str::uuid()])->assertConflict();
    }

    public function test_friendly_schedule_form_and_outlet_summary_preserve_owner_scope(): void
    {
        $allowed=$this->owner('chart-allowed');$outside=$this->owner('chart-outside');
        foreach ([$allowed,$outside] as $owner) {
            $outlet=Outlet::create(['owner_id'=>$owner->id,'code'=>'chart','name'=>$owner->name.' outlet']);
            $device=Device::factory()->create(['current_owner_id'=>$owner->id,'current_outlet_id'=>$outlet->id]);
            foreach (['completed','failed'] as $status) \App\Domain\Measurement\Measurement::create([
                'id'=>(string)\Illuminate\Support\Str::uuid(),'device_id'=>$device->id,'owner_id'=>$owner->id,'outlet_id'=>$outlet->id,
                'trigger'=>'dashboard','status'=>$status,'quality'=>$status==='completed'?'stable':null,
                'nitrogen_percent_calculated'=>$status==='completed'?99.8:null,'completed_at'=>now(),
            ]);
        }
        $this->actingAs($this->userWithRole('owner_admin',$allowed));
        $this->get('/measurements')->assertOk()->assertSee('chart-allowed outlet')->assertDontSee('chart-outside outlet')->assertSee('1 stabil')->assertSee('1 gagal / belum berhasil');
        $this->get('/schedules')->assertOk()->assertSee('name="frequency"',false)->assertSee('name="timezone"',false)->assertDontSee('name="cron_rule"',false);
    }

    public function test_search_handles_typos_and_respects_owner_and_device_scope(): void
    {
        $owner = $this->owner('search-owner');
        $outside = $this->owner('search-outside');
        $allowed = Device::factory()->create(['name' => 'Nitrogen Bandung', 'hardware_id' => '020000000104', 'current_owner_id' => $owner->id]);
        $hidden = Device::factory()->create(['name' => 'Nitrogen Rahasia', 'current_owner_id' => $outside->id]);
        $sameOwnerHidden = Device::factory()->create(['name' => 'Nitrogen Jakarta', 'current_owner_id' => $owner->id]);
        $user = $this->userWithRole('viewer', $owner);
        $user->devices()->attach($allowed->id);
        $this->actingAs($user)->getJson('/dashboard-search?q=bandng')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.label', 'Nitrogen Bandung');
        $this->getJson('/dashboard-search?q=020000000104')->assertJsonPath('data.0.detail', '020000000104');
        $this->getJson('/dashboard-search?q=nitrogen')->assertJsonCount(1, 'data')->assertDontSee($hidden->name)->assertDontSee($sameOwnerHidden->name);
        $this->getJson('/dashboard-search?q=%25%25')->assertJsonCount(0, 'data');
        $this->getJson('/dashboard-search?q=x')->assertUnprocessable();
        $this->assertDatabaseCount('device_commands', 0);
    }

    public function test_search_requires_login_and_view_permission(): void
    {
        Device::factory()->create(['name' => 'Nitrogen Secret']);
        $this->getJson('/dashboard-search?q=nitrogen')->assertUnauthorized();
        $user = User::create(['name' => 'No role', 'email' => 'no-role@example.test', 'password' => 'test-only', 'status' => 'active', 'must_change_password' => false]);
        $this->actingAs($user)->getJson('/dashboard-search?q=nitrogen')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_monitoring_preview_limits_rows_without_removing_activity_history(): void
    {
        $device = Device::factory()->create();
        $ids = [];
        foreach (range(0, 5) as $i) {
            $ids[] = $id = (string) \Illuminate\Support\Str::uuid();
            DB::table('device_commands')->insert(['message_id' => $id, 'device_id' => $device->id,
                'name' => 'sensor.read', 'payload' => '{}', 'wire_payload' => '{}', 'payload_hash' => str_repeat('a', 64),
                'status' => $i === 5 ? 'failed' : 'completed', 'error_code' => $i === 5 ? 'SENSOR_ERROR' : null,
                'issued_at' => now()->subMinutes(6 - $i), 'expires_at' => now(), 'terminal_at' => now(),
                'actor_type' => 'system', 'created_at' => now()->subMinutes(6 - $i)]);
        }
        $this->actingAs($this->userWithRole('superadmin'));
        $this->get('/devices/'.$device->id)->assertOk()->assertSee('monitoring-console', false)
            ->assertSee('data-stream-feedback', false)->assertSee('Lihat riwayat aktivitas');
        $panels = $this->getJson('/devices/'.$device->id.'?panels=1')->assertOk()->json('panels');
        self::assertStringNotContainsString($ids[0], $panels['history']);
        foreach (array_slice($ids, 1) as $id) self::assertStringContainsString($id, $panels['history']);
        self::assertStringContainsString('SENSOR_ERROR', $panels['history']);
        self::assertStringNotContainsString('Status operasi', $panels['readings']);
        self::assertStringContainsString('Status operasi', $panels['status']);
        $this->get('/devices/'.$device->id.'?section=history')->assertOk()->assertSee($ids[0]);
        $this->assertDatabaseCount('device_commands', 6);
        $this->assertDatabaseCount('jobs', 0);
    }

    public function test_live_history_filters_before_limit_and_keeps_terminal_sensor_commands(): void
    {
        $device = Device::factory()->create();
        $sensorId = (string) \Illuminate\Support\Str::uuid();
        foreach (range(0, 24) as $i) {
            DB::table('device_commands')->insert(['message_id' => $i === 0 ? $sensorId : (string) \Illuminate\Support\Str::uuid(), 'device_id' => $device->id,
                'name' => $i === 0 ? 'sensor.read' : 'config.read', 'payload' => '{}', 'wire_payload' => '{}', 'payload_hash' => str_repeat('a', 64),
                'status' => 'completed', 'issued_at' => now()->subMinutes(30 - $i), 'expires_at' => now(),
                'terminal_at' => now(), 'actor_type' => 'system', 'created_at' => now()->subMinutes(30 - $i)]);
        }
        $this->actingAs($this->userWithRole('superadmin'));
        $response = $this->getJson('/devices/'.$device->id.'?panels=1&section=live')->assertOk();
        $html = $response->json('panels.history');
        self::assertStringContainsString($sensorId, $html);
        self::assertStringContainsString('Baca sensor', $html);
        self::assertStringContainsString('Selesai', $html);
        self::assertStringNotContainsString('Baca konfigurasi', $html);
        $this->get('/devices/'.$device->id.'?section=history')->assertOk()->assertSee('Baca konfigurasi');
        $empty = Device::factory()->create();
        $this->get('/devices/'.$empty->id)->assertOk()->assertSee('Belum ada perintah pemantauan sensor.');
    }

    public function test_summary_and_detail_share_idle_and_valve_labels_and_nested_navigation(): void
    {
        $device = Device::factory()->create();
        $boot = (string) \Illuminate\Support\Str::uuid();
        \App\Domain\Fleet\DeviceStateProjection::create(['device_id' => $device->id, 'boot_id' => $boot, 'fsm' => 'idle']);
        \App\Domain\Messaging\DeviceMessage::create(['device_id' => $device->id, 'message_id' => (string) \Illuminate\Support\Str::uuid(),
            'topic_kind' => 'event', 'message_stage' => 'event', 'name' => 'fsm.changed', 'boot_id' => $boot,
            'received_at' => now(), 'payload_hash' => str_repeat('a', 64), 'payload' => ['uptime_ms' => 1000, 'data' => ['to' => 'idle']]]);
        $this->actingAs($this->userWithRole('superadmin'));
        $this->get('/')->assertOk()->assertSee('Idle')->assertSee('Tertutup')->assertSee('Penjelasan Total perangkat')
            ->assertDontSee('Menu perangkat terpilih')->assertSee('Pemantauan & Kendali', false);
        $this->get('/devices/'.$device->id)->assertOk()->assertSee('Idle')->assertSee('Tertutup')
            ->assertSeeInOrder(['Ringkasan & perangkat', 'Menu perangkat terpilih', 'Pemantauan', 'Riwayat pengukuran'], false);
    }

    public function test_pressure_alarm_remains_visible_on_every_device_section_while_offline(): void
    {
        $device = Device::factory()->create();
        $device->state()->create(['online_status' => 'offline', 'fsm' => 'error']);
        DB::table('device_alarms')->insert(['alarm_id' => (string) \Illuminate\Support\Str::uuid(),
            'device_id' => $device->id, 'code' => 'PRESSURE_OVER_LIMIT', 'severity' => 'critical',
            'message' => 'Pressure trip', 'latched' => true, 'raised_at' => now()]);
        $this->actingAs($this->userWithRole('superadmin'));
        foreach (['live', 'measurement', 'history', 'config', 'wifi', 'calibration', 'safety', 'ota'] as $section) {
            $this->get('/devices/'.$device->id.'?section='.$section)->assertOk()
                ->assertSee('Tekanan berlebih')->assertSee('alarm masih aktif');
            $panel = $this->getJson('/devices/'.$device->id.'?panels=1&section='.$section)->assertOk()->json('panels.status');
            self::assertStringContainsString('Tekanan berlebih', $panel);
        }
        $this->assertDatabaseCount('device_commands', 0);
        $this->assertDatabaseCount('jobs', 0);
    }

    public function test_device_condition_uses_current_boot_snapshot_and_all_active_alarms(): void
    {
        $device = Device::factory()->create();
        $other = Device::factory()->create();
        $boot = (string) \Illuminate\Support\Str::uuid();
        $device->state()->create(['boot_id' => $boot, 'online_status' => 'offline', 'fsm' => 'idle']);
        $command = \App\Domain\Messaging\DeviceCommand::create([
            'message_id' => (string) \Illuminate\Support\Str::uuid(), 'device_id' => $device->id,
            'name' => 'device.snapshot.read', 'payload' => [], 'wire_payload' => '{}',
            'payload_hash' => str_repeat('a', 64), 'actor_type' => 'system',
            'status' => 'completed', 'issued_at' => now(), 'expires_at' => now()->addMinute(),
        ]);
        $snapshot = \App\Domain\Messaging\DeviceMessage::create([
            'device_id' => $device->id, 'message_id' => $command->message_id,
            'name' => 'device.snapshot.read', 'topic_kind' => 'response', 'message_stage' => 'terminal',
            'status' => 'completed', 'boot_id' => $boot, 'payload_hash' => str_repeat('b', 64), 'received_at' => now(),
            'payload' => ['uptime_ms' => 1000, 'data' => [
                'connectivity' => ['wifi_status' => 'connected', 'ssid' => 'Outlet <uji>', 'active_profile' => 'backup', 'rssi_dbm' => -62],
                'firmware' => ['version' => '1.2.3-test'], 'faults' => ['active' => []],
            ]],
        ]);
        foreach (range(1, 23) as $index) {
            DB::table('device_alarms')->insert(['alarm_id' => (string) \Illuminate\Support\Str::uuid(),
                'device_id' => $index === 23 ? $other->id : $device->id, 'code' => 'SENSOR_ERROR',
                'severity' => 'warning', 'message' => 'Test fault', 'latched' => true, 'raised_at' => now(),
                'cleared_at' => $index === 22 ? now() : null]);
        }
        $this->actingAs($this->userWithRole('superadmin'));
        $this->get('/devices/'.$device->id)->assertOk()->assertSee('21 alarm aktif');
        $html = $this->getJson('/devices/'.$device->id.'?panels=1')->assertOk()->json('panels.readings');
        foreach (['21 alarm aktif', 'Outlet &lt;uji&gt;', 'backup', '-62 dBm', '1.2.3-test', 'Snapshot diterima', 'Solenoid valve', 'Durasi clear'] as $text) {
            self::assertStringContainsString($text, $html);
        }
        self::assertStringNotContainsString('Tidak ada alarm', $html);
        self::assertStringNotContainsString('condition-provenance', $html);
        self::assertStringNotContainsString('condition-alarm-link', $html);
        $payload = $snapshot->payload;
        $payload['data']['connectivity']['wifi_status'] = 'disconnected';
        $payload['data']['connectivity']['rssi_dbm'] = 0;
        $snapshot->update(['payload' => $payload]);
        $html = $this->getJson('/devices/'.$device->id.'?panels=1')->assertOk()->json('panels.readings');
        self::assertStringContainsString('Tidak terhubung saat snapshot', $html);
        self::assertStringNotContainsString('0 dBm', $html);
        $device->state()->update(['boot_id' => (string) \Illuminate\Support\Str::uuid()]);
        $html = $this->getJson('/devices/'.$device->id.'?panels=1')->assertOk()->json('panels.readings');
        self::assertStringContainsString('Snapshot belum tersedia', $html);
        self::assertStringContainsString('21 alarm aktif', $html);
        self::assertStringNotContainsString('1.2.3-test', $html);
        self::assertStringNotContainsString('Outlet &lt;uji&gt;', $html);
        $this->assertDatabaseCount('device_commands', 1);
        $this->assertDatabaseCount('jobs', 0);
    }

    public function test_stream_countdown_is_scoped_and_does_not_complete_the_command(): void
    {
        $this->travelTo(\Carbon\CarbonImmutable::parse('2026-10-16T06:00:00Z'));
        $device = Device::factory()->create();
        $command = \App\Domain\Messaging\DeviceCommand::create([
            'message_id' => (string) \Illuminate\Support\Str::uuid(), 'device_id' => $device->id,
            'name' => 'sensor.stream.start', 'payload' => ['data' => ['duration_ms' => 60000]],
            'wire_payload' => '{}', 'payload_hash' => str_repeat('a', 64), 'actor_type' => 'system',
            'status' => 'queued', 'issued_at' => now(), 'expires_at' => now()->addMinute(),
        ]);
        $presentation = app(\App\Application\DeviceStreamPresentation::class);
        self::assertNull($presentation->forDevice(Device::factory()->create()));
        self::assertNull($presentation->forDevice($device)['remaining_ms']);
        $command->update(['status' => 'accepted', 'accepted_at' => now()]);
        $this->travel(10)->seconds();
        self::assertSame(50000, $presentation->forDevice($device)['remaining_ms']);
        $this->actingAs($this->userWithRole('superadmin'));
        $html = $this->getJson('/devices/'.$device->id.'?panels=1')->assertOk()->json('panels.stream');
        self::assertStringContainsString('Hentikan pemantauan', $html);
        self::assertStringContainsString('data-stream-remaining="50000"', $html);
        self::assertStringNotContainsString('wire_payload', $html);
        $this->travel(60)->seconds();
        self::assertSame(0, $presentation->forDevice($device)['remaining_ms']);
        self::assertSame('accepted', $command->fresh()->status);
        $command->update(['status' => 'completed', 'terminal_at' => now()]);
        self::assertNull($presentation->forDevice($device));
        $this->assertDatabaseCount('device_commands', 1);
        $this->assertDatabaseCount('jobs', 0);
    }

    public function test_safety_progress_uses_reported_snapshot_and_never_advances_with_browser_time(): void
    {
        $device = Device::factory()->create();
        $boot = (string) \Illuminate\Support\Str::uuid();
        $device->state()->create(['boot_id' => $boot, 'online_status' => 'offline', 'fsm' => 'error']);
        $command = \App\Domain\Messaging\DeviceCommand::create([
            'message_id' => (string) \Illuminate\Support\Str::uuid(), 'device_id' => $device->id,
            'name' => 'device.snapshot.read', 'payload' => [], 'wire_payload' => '{}',
            'payload_hash' => str_repeat('a', 64), 'actor_type' => 'system',
            'status' => 'completed', 'issued_at' => now(), 'expires_at' => now()->addMinute(),
        ]);
        \App\Domain\Messaging\DeviceMessage::create(['device_id' => $device->id,
            'message_id' => $command->message_id, 'name' => 'device.snapshot.read', 'topic_kind' => 'response',
            'message_stage' => 'terminal', 'status' => 'completed', 'boot_id' => $boot,
            'payload_hash' => str_repeat('b', 64), 'received_at' => now(),
            'payload' => ['uptime_ms' => 1000, 'data' => ['faults' => ['active' => [
                ['code' => 'PRESSURE_OVER_LIMIT', 'severity' => 'critical', 'latched' => true, 'reset_eligible' => false,
                    'details' => ['safe_duration_ms' => 3200, 'required_duration_ms' => 10000]],
            ]]]]]);
        DB::table('device_alarms')->insert(['alarm_id' => (string) \Illuminate\Support\Str::uuid(),
            'device_id' => $device->id, 'code' => 'PRESSURE_OVER_LIMIT', 'severity' => 'critical',
            'message' => 'Pressure trip', 'latched' => true, 'raised_at' => now()]);
        $this->actingAs($this->userWithRole('superadmin'));
        foreach ([0, 60] as $elapsed) {
            $this->travel($elapsed)->seconds();
            $response = $this->getJson('/devices/'.$device->id.'?panels=1&section=safety')->assertOk()
                ->assertJsonPath('context.online', 'offline')->assertJsonPath('safety.faults.0.eligible', false);
            $html = $response->json('panels.safety');
            self::assertStringContainsString('value="3200" max="10000"', $html);
            self::assertStringContainsString('Syarat reset belum terpenuhi.', $html);
            self::assertMatchesRegularExpression('/data-fault-code="PRESSURE_OVER_LIMIT"\s+disabled/', $html);
        }
        $this->assertDatabaseCount('device_commands', 1);
    }

    public function test_sensor_metadata_copy_renders_both_status_sources_without_blade_directives(): void
    {
        $device = Device::factory()->create();
        $boot = (string) \Illuminate\Support\Str::uuid();
        $device->state()->create(['boot_id' => $boot, 'online_status' => 'online', 'fsm' => 'idle']);
        $command = \App\Domain\Messaging\DeviceCommand::create([
            'message_id' => (string) \Illuminate\Support\Str::uuid(), 'device_id' => $device->id,
            'name' => 'device.snapshot.read', 'payload' => [], 'wire_payload' => '{}',
            'payload_hash' => str_repeat('a', 64), 'actor_type' => 'system',
            'status' => 'completed', 'issued_at' => now(), 'expires_at' => now()->addMinute(),
        ]);
        $snapshot = \App\Domain\Messaging\DeviceMessage::create([
            'device_id' => $device->id, 'message_id' => $command->message_id,
            'name' => 'device.snapshot.read', 'topic_kind' => 'response', 'message_stage' => 'terminal',
            'status' => 'completed', 'boot_id' => $boot, 'payload_hash' => str_repeat('b', 64), 'received_at' => now(),
            'payload' => ['uptime_ms' => 1000, 'data' => ['sensor' => ['oxygen_calibrated_percent' => 20.95]]],
        ]);
        $this->actingAs($this->userWithRole('superadmin'));
        foreach ([true, false] as $hasStatus) {
            $payload = $snapshot->payload;
            if ($hasStatus) $payload['data']['sensor']['sensor_status'] = '0000';
            else unset($payload['data']['sensor']['sensor_status']);
            $snapshot->update(['payload' => $payload]);
            $expected = $hasStatus ? 'Faktor dan usia mengikuti metadata ini.' : 'Faktor, usia, dan status mengikuti metadata ini.';
            $this->get('/devices/'.$device->id)->assertOk()->assertSee($expected)->assertDontSee('@if(')->assertDontSee('@endif');
            $html = $this->getJson('/devices/'.$device->id.'?panels=1')->assertOk()->json('panels.readings');
            self::assertStringContainsString($expected, $html);
            self::assertStringContainsString('Metadata lengkap:', $html);
            self::assertStringContainsString($snapshot->message_id, $html);
            self::assertStringNotContainsString('@if(', $html);
            self::assertStringNotContainsString('@endif', $html);
        }
    }

    public function test_measurement_details_use_matching_terminal_response_and_preserve_missing_values(): void
    {
        Queue::fake();
        $owner = $this->owner('measurement-detail');
        $outlet = Outlet::create(['owner_id'=>$owner->id, 'code'=>'detail', 'name'=>'Detail']);
        $device = Device::factory()->create(['current_owner_id'=>$owner->id, 'current_outlet_id'=>$outlet->id]);
        $measurement = \App\Domain\Measurement\Measurement::create(['id'=>(string) \Illuminate\Support\Str::uuid(), 'device_id'=>$device->id,
            'owner_id'=>$owner->id, 'outlet_id'=>$outlet->id, 'status'=>'completed', 'quality'=>'stable', 'trigger'=>'dashboard',
            'started_at'=>'2026-10-21T03:54:50Z', 'completed_at'=>'2026-10-21T03:55:33Z', 'nitrogen_percent_calculated'=>96.89975]);
        $service = app(\App\Support\MeasurementPresentation::class);
        self::assertArrayNotHasKey('duration_ms', $service->details($device, $measurement)['data']);
        self::assertArrayNotHasKey('solenoid_open', $service->details($device, $measurement)['data']);
        $data = ['measurement_id'=>$measurement->id, 'solenoid_open'=>false, 'sample_count'=>43, 'started_at'=>'2026-10-21T03:54:50.183Z',
            'completed_at'=>'2026-10-21T03:55:32.410Z', 'duration_ms'=>42121, 'oxygen_raw_percent'=>2.825, 'calibration_factor'=>1.097433,
            'oxygen_calibrated_percent'=>3.100249, 'other_gases_percent'=>0, 'nitrogen_percent_calculated'=>96.89975,
            'pp_o2_mbar'=>27.2, 'pressure_mbar'=>963, 'temperature_celsius'=>31.41, 'window_range_percent'=>0.010974,
            'window_stddev_percent'=>0.005487, 'window_slope_percent_per_s'=>-0.00169, 'quality'=>'stable'];
        $outside = Device::factory()->create();
        foreach ([$outside, $device] as $target) {
            \App\Domain\Messaging\DeviceMessage::create(['device_id'=>$target->id, 'message_id'=>$measurement->id, 'name'=>'measurement.start',
                'topic_kind'=>'response', 'message_stage'=>'terminal', 'status'=>'completed', 'received_at'=>now(), 'payload_hash'=>str_repeat('a',64),
                'payload'=>['data'=>array_merge($data, ['duration_ms'=>$target->id === $device->id ? 42121 : 99999, 'private_note'=>'not-for-ui'])]]);
        }
        self::assertEquals($data, $service->details($device, $measurement)['data']);
        self::assertSame([], $service->details($outside, $measurement)['data']);
        $this->actingAs($this->userWithRole('superadmin'));
        $page = $this->get('/devices/'.$device->id.'?section=measurement')->assertOk();
        foreach (['42121 ms','42.121 detik','0 %','-0.00169 %/s','10:55:32.410 WIB','Tertutup','31.4 °C','963.0 mbar abs'] as $text) $page->assertSee($text);
        $page->assertDontSee('99999')->assertDontSee('not-for-ui')->assertDontSee('LuminOx')->assertSee('data-hover-help',false);
        $modal = $this->getJson('/devices/'.$device->id.'?measurement_detail='.$measurement->id)->assertOk()->assertJsonPath('id',$measurement->id)->json('html');
        foreach (['Salin ID','42.121 detik','max(xᵢ) − min(xᵢ)','σ = √','Σ((tᵢ − t̄)(xᵢ − x̄))','-0.00169 %/s','<dt>Status</dt><dd>Selesai</dd>'] as $text) self::assertStringContainsString($text,$modal);
        self::assertStringNotContainsString('private_note',$modal);
        $this->getJson('/devices/'.$outside->id.'?measurement_detail='.$measurement->id)->assertNotFound();
        $this->getJson('/devices/'.$device->id.'?measurement_detail=not-a-uuid')->assertUnprocessable();
        self::assertSame('2026-10-21 03:55:33', $measurement->fresh()->completed_at->format('Y-m-d H:i:s'));
        $this->assertDatabaseCount('device_commands', 0);
    }

    public function test_measurement_states_keep_control_local_and_history_preview_bounded(): void
    {
        Queue::fake();
        $owner = $this->owner('measurement-states');
        $outlet = Outlet::create(['owner_id'=>$owner->id,'code'=>'states','name'=>'States']);
        $device = Device::factory()->create(['current_owner_id'=>$owner->id,'current_outlet_id'=>$outlet->id]);
        $this->actingAs($this->userWithRole('superadmin'));
        $ids = [];
        for ($i=0; $i<6; $i++) {
            $m = \App\Domain\Measurement\Measurement::create(['id'=>(string) \Illuminate\Support\Str::uuid(), 'device_id'=>$device->id,
                'owner_id'=>$owner->id,'outlet_id'=>$outlet->id,'status'=>'failed','trigger'=>'dashboard','terminal_error_code'=>'MEASUREMENT_STABILITY_TIMEOUT', 'created_at'=>now()->subMinutes(6-$i)]);
            $m->forceFill(['created_at'=>now()->subMinutes(6-$i)])->save();
            $ids[] = $m->id;
        }
        $this->get('/devices/'.$device->id.'?section=measurement')->assertOk()->assertDontSee($ids[0])->assertSee($ids[1]);
        $this->get('/devices/'.$device->id.'?section=history')->assertOk()->assertSee($ids[0]);
        foreach (['queued','accepted','active','failed','cancelled'] as $status) {
            $m->update(['status'=>$status, 'terminal_error_code'=>$status === 'failed' ? 'MEASUREMENT_STABILITY_TIMEOUT' : null]);
            $panels = $this->getJson('/devices/'.$device->id.'?section=measurement&panels=1')->assertOk()->json('panels');
            $pending = in_array($status,['queued','accepted','active']);
            self::assertStringContainsString('data-measurement-state="'.($pending?'pending':'idle').'"', $panels['measurement-control']);
            self::assertStringNotContainsString('Batalkan pengukuran</button>', $panels['readings']);
            if ($pending) self::assertStringContainsString('data-measurement-action', $panels['measurement-control']);
            if ($status === 'failed') self::assertStringContainsString('Pembacaan belum stabil hingga batas waktu berakhir.', $panels['readings']);
        }
        $m->update(['status'=>'failed','terminal_error_code'=>'MEASUREMENT_CANCELLED']);
        self::assertSame('Dibatalkan', \App\Support\MeasurementPresentation::label($m));
        $m->update(['terminal_error_code'=>'OTHER_FAILURE']);
        self::assertStringNotContainsString('batas waktu', \App\Support\MeasurementPresentation::description($m));
        $this->assertDatabaseCount('device_commands',0);
    }

    public function test_measurement_countdown_uses_accepted_command_and_never_decides_terminal_state(): void
    {
        Queue::fake();
        $this->travelTo(\Carbon\CarbonImmutable::parse('2026-10-22T03:00:00Z'));
        $owner = $this->owner('countdown-owner');
        $outlet = Outlet::create(['owner_id'=>$owner->id,'code'=>'countdown','name'=>'Countdown']);
        $device = Device::factory()->create(['current_owner_id'=>$owner->id,'current_outlet_id'=>$outlet->id]);
        $m = \App\Domain\Measurement\Measurement::create(['id'=>(string) \Illuminate\Support\Str::uuid(),'device_id'=>$device->id,'owner_id'=>$owner->id,'outlet_id'=>$outlet->id,'status'=>'queued','trigger'=>'dashboard']);
        $command = \App\Domain\Messaging\DeviceCommand::create(['message_id'=>$m->id,'device_id'=>$device->id,'name'=>'measurement.start','payload'=>['data'=>['timeout_ms'=>120000,'emit_samples'=>true]],'wire_payload'=>'{}','payload_hash'=>str_repeat('a',64),'actor_type'=>'system','status'=>'queued','issued_at'=>now(),'expires_at'=>now()->addMinute()]);
        $service = app(\App\Support\MeasurementPresentation::class);
        self::assertNull($service->details($device,$m)['remaining_ms']);
        $command->update(['status'=>'accepted','accepted_at'=>now()]);
        $m->update(['status'=>'active','started_at'=>now()]);
        $this->travel(20)->seconds();
        self::assertSame(100000,$service->details($device,$m)['remaining_ms']);
        $this->actingAs($this->userWithRole('superadmin'));
        $panels = $this->getJson('/devices/'.$device->id.'?section=measurement&panels=1')->assertOk()->json('panels');
        self::assertStringContainsString('data-measurement-remaining="100000"',$panels['measurement-control']);
        self::assertStringContainsString('Mengirim pembatalan…',$panels['measurement-control']);
        self::assertStringNotContainsString('Solenoid valve saat respons akhir',$panels['readings']);
        self::assertStringNotContainsString('<dt>Waktu selesai</dt>',$panels['readings']);
        self::assertStringNotContainsString('<dt>Mutu hasil</dt>',$panels['readings']);
        $this->travel(120)->seconds();
        self::assertSame(0,$service->details($device,$m)['remaining_ms']);
        self::assertSame('active',$m->fresh()->status);
        self::assertSame('accepted',$command->fresh()->status);
        $m->update(['status'=>'failed','terminal_error_code'=>'MEASUREMENT_STABILITY_TIMEOUT']);
        self::assertNull($service->details($device,$m)['remaining_ms']);
        $this->assertDatabaseCount('device_commands',1);
        $this->assertDatabaseCount('jobs',0);
    }

    private function owner(string $name): Owner
    {
        return Owner::create(['code' => $name, 'name' => $name, 'status' => 'active']);
    }

    private function userWithRole(string $role, ?Owner $owner = null): User
    {
        $user = User::create([
            'name' => 'Dashboard test user', 'email' => 'dashboard@example.test',
            'password' => 'test-only-password', 'status' => 'active', 'must_change_password' => false,
        ]);
        $this->grantRole($user, $role, $owner);

        return $user;
    }

    private function grantRole(User $user, string $role, ?Owner $owner): void
    {
        if ($owner !== null) {
            $user->owners()->syncWithoutDetaching([$owner->id]);
        }
        DB::table('user_roles')->insert([
            'user_id' => $user->id, 'role_id' => DB::table('roles')->where('name', $role)->value('id'),
            'owner_id' => $owner?->id,
        ]);
    }
}
