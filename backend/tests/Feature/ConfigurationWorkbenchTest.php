<?php

namespace Tests\Feature;

use App\Application\CommandDataValidator;
use App\Domain\Fleet\Device;
use App\Domain\Identity\User;
use App\Domain\Tenancy\Owner;
use App\Support\ConfigurationPresentation;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class ConfigurationWorkbenchTest extends TestCase
{
    use RefreshDatabase;

    private Device $device;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite(); $this->seed(); Queue::fake();
        $owner = Owner::create(['code'=>'config-test', 'name'=>'Configuration test', 'status'=>'active']);
        $this->device = Device::factory()->create(['current_owner_id'=>$owner->id]);
        $this->device->state()->create(['online_status'=>'online', 'fsm'=>'idle']);
    }

    private function loginAs(string $role): void
    {
        $user = User::create(['name'=>'Configuration user', 'email'=>$role.'@example.test', 'password'=>'test-only-password', 'status'=>'active', 'must_change_password'=>false]);
        $user->owners()->attach($this->device->current_owner_id);
        DB::table('user_roles')->insert(['user_id'=>$user->id, 'role_id'=>DB::table('roles')->where('name',$role)->value('id'), 'owner_id'=>$role === 'superadmin' ? null : $this->device->current_owner_id]);
        $this->actingAs($user);
    }

    public function test_reading_time_uses_completed_read_response_and_never_write_time(): void
    {
        $this->configuration(); $this->loginAs('superadmin');
        $url = '/devices/'.$this->device->id.'?section=config&panels=1';
        $this->getJson($url)->assertOk()->assertJsonPath('panels.configuration', fn ($html) => str_contains($html, 'Terakhir dibaca · Belum tersedia'));
        foreach ([['config.read','completed','2026-10-26 07:00:00'], ['config.update','completed','2026-10-26 08:00:00'], ['config.read','failed','2026-10-26 09:00:00']] as [$name,$status,$time]) {
            \App\Domain\Messaging\DeviceMessage::create(['device_id'=>$this->device->id,'message_id'=>(string) \Illuminate\Support\Str::uuid(),
                'topic_kind'=>'response','message_stage'=>'terminal','name'=>$name,'status'=>$status,
                'payload'=>['data'=>['config_revision'=>9]],'payload_hash'=>str_repeat('a',64),'received_at'=>$time]);
        }
        DB::table('device_configs')->where('device_id',$this->device->id)->update(['revision'=>10,'synced_at'=>'2026-10-26 08:00:00']);
        $html = $this->getJson($url)->assertOk()->json('panels.configuration');
        self::assertStringContainsString('26-10-2026 14:00:00 WIB',$html);
        self::assertStringContainsString('Revisi 10',$html);
        self::assertStringNotContainsString('26-10-2026 15:00:00 WIB',$html);
        $this->assertDatabaseCount('device_commands',0);
    }

    private function configuration(): void
    {
        DB::table('device_configs')->insert(['device_id'=>$this->device->id, 'revision'=>40, 'config'=>json_encode([
            'mqtt'=>['keepalive_seconds'=>15], 'buzzer'=>['enabled'=>false],
            'measurement'=>['default_timeout_ms'=>120000, 'sample_event_interval_ms'=>2002, 'other_gases_percent'=>0],
            'stability'=>['window_samples'=>10, 'min_stable_duration_ms'=>10000, 'max_range_percent'=>0.05, 'max_stddev_percent'=>0.02, 'max_abs_slope_percent_per_s'=>0.005],
            'calibration'=>['factor'=>1.097433, 'method'=>'auto', 'min_idle_hours'=>10, 'ambient_min_percent'=>19, 'ambient_max_percent'=>21.5, 'auto_timeout_ms'=>120000],
            'sensor'=>['max_frame_age_ms'=>2500, 'frame_timeout_ms'=>2500, 'read_timeout_ms'=>5000],
            'pressure'=>['clear_mbar'=>1050, 'warning_mbar'=>1100, 'trip_mbar'=>1150, 'trip_consecutive_samples'=>1, 'clear_duration_ms'=>10000],
            'time'=>['ntp_resync_hours'=>1, 'ntp_sync_timeout_ms'=>10000, 'ntp_max_valid_age_hours'=>24, 'ntp_urgent_cooldown_ms'=>60000, 'ntp_recent_sync_guard_ms'=>300000, 'command_clock_skew_tolerance_ms'=>5000],
        ]), 'hash'=>str_repeat('a',64), 'synced_at'=>now()]);
    }

    public function test_versioned_restore_defaults_cover_only_mutable_paths_and_permissions(): void
    {
        $profile = \App\Support\ConfigurationDefaults::profile();
        self::assertSame('V2.4', $profile['version']);
        $rules = CommandDataValidator::configRules();
        $paths = array_keys($profile['values']); $allowed = array_keys($rules);
        sort($paths); sort($allowed); self::assertSame($allowed, $paths);
        self::assertCount(28, $profile['values']);
        self::assertSame(72, $profile['values']['calibration.min_idle_hours']);
        self::assertSame(30, $profile['values']['mqtt.keepalive_seconds']);
        self::assertSame(0.005, $profile['values']['stability.max_abs_slope_percent_per_s']);
        foreach ($profile['values'] as $path => $value) {
            $rule = $rules[$path];
            if ($rule[0] === 'boolean') { self::assertIsBool($value); continue; }
            self::assertGreaterThanOrEqual($rule[1], $value);
            self::assertLessThanOrEqual($rule[2], $value);
        }
        $this->configuration(); $this->loginAs('superadmin');
        $this->get('/devices/'.$this->device->id.'?section=config')->assertOk()
            ->assertSee('Buka semua')->assertSee('Tutup semua')->assertSee('data-restore-defaults', false)
            ->assertSee('Role Project V2.4');
        foreach (['owner_admin', 'technician'] as $role) {
            $this->loginAs($role);
            $this->get('/devices/'.$this->device->id.'?section=config')->assertOk()
                ->assertDontSee('data-restore-defaults', false)->assertSee('Buka semua');
        }
        $this->assertDatabaseCount('device_commands', 0);
    }

    public function test_single_category_list_uses_operator_labels_and_exact_units_without_sending_commands(): void
    {
        $this->configuration(); $this->loginAs('superadmin');
        $response = $this->get('/devices/'.$this->device->id.'?section=config')->assertOk();
        $response->assertSee('configuration-console')->assertSee('Terakhir dibaca')->assertSee('120 detik')->assertSee('2.002 detik')
            ->assertSee('Simpangan baku maksimum')->assertSee('Laju perubahan maksimum')->assertSee('Nonaktif')->assertSee('Asumsi gas lain')
            ->assertSee('data-can-edit="true"',false)->assertSee('data-safety="true"',false)
            ->assertDontSee('Konfigurasi terakhir dibaca')->assertDontSee('<summary>Ubah konfigurasi</summary>',false)->assertDontSee('default timeout ms');
        self::assertSame(8, substr_count($response->getContent(), 'data-config-group='));
        $previous = -1;
        foreach (array_keys(ConfigurationPresentation::groups()) as $group) {
            $position = strpos($response->getContent(), 'data-config-group="'.$group.'"');
            self::assertGreaterThan($previous, $position); $previous = $position;
        }
        $this->assertDatabaseCount('device_commands',0);
    }

    public function test_read_only_and_safety_permissions_are_distinct_and_projection_keeps_raw_api_units(): void
    {
        $this->configuration(); $this->loginAs('technician');
        $this->get('/devices/'.$this->device->id.'?section=config')->assertOk()->assertSee('data-can-edit="false"',false);
        $this->loginAs('owner_admin');
        $this->get('/devices/'.$this->device->id.'?section=config')->assertOk()->assertSee('data-can-edit="true"',false)->assertSee('data-safety="false"',false);
        $this->getJson('/devices/'.$this->device->id.'?section=config&panels=1')->assertOk()
            ->assertJsonPath('config.values.measurement.sample_event_interval_ms',2002)->assertJsonPath('config.values.buzzer.enabled',false);
        $this->loginAs('viewer');
        $this->get('/devices/'.$this->device->id.'?section=config')->assertForbidden();
        $this->assertDatabaseCount('device_commands',0);
    }

    public function test_empty_configuration_does_not_invent_defaults_and_every_editable_field_has_presentation_metadata(): void
    {
        $this->loginAs('superadmin');
        $this->get('/devices/'.$this->device->id.'?section=config')->assertOk()->assertSee('Belum ada konfigurasi')->assertDontSee('120 detik');
        $fields = ConfigurationPresentation::fields();
        foreach (CommandDataValidator::configRules() as $path=>$rule) {
            self::assertArrayHasKey($path,$fields);
            self::assertGreaterThan(0,$fields[$path]['scale']);
        }
        self::assertArrayNotHasKey('calibration.factor',CommandDataValidator::configRules());
        self::assertSame('—',ConfigurationPresentation::value(null,$fields['buzzer.enabled']));
        self::assertSame('0 %',ConfigurationPresentation::value(0,$fields['measurement.other_gases_percent']));
    }

    public function test_first_measurement_form_uses_stored_defaults_even_offline_and_without_config_view(): void
    {
        $this->configuration();
        $values = json_decode(DB::table('device_configs')->where('device_id', $this->device->id)->value('config'), true);
        $values['measurement']['default_timeout_ms'] = 100000;
        DB::table('device_configs')->where('device_id', $this->device->id)->update(['config'=>json_encode($values), 'synced_at'=>now()->subDays(30)]);
        $this->device->state()->update(['online_status'=>'offline']);
        $this->loginAs('operator');
        $response = $this->get('/devices/'.$this->device->id.'?section=measurement')->assertOk();
        $response->assertSee('value="100" data-increment="1"', false)
            ->assertSee('value="2.002" data-increment="1"', false);
        // Full configuration remains protected, including in periodic projections.
        $this->getJson('/devices/'.$this->device->id.'?section=measurement&panels=1')->assertOk()->assertJsonPath('config', null);
        self::assertMatchesRegularExpression('/window\.NP_CONFIG=null;/', $response->getContent());
        $this->assertDatabaseCount('device_commands', 0);
    }

    public function test_missing_measurement_defaults_are_empty_instead_of_invented_device_values(): void
    {
        $this->loginAs('operator');
        $response = $this->get('/devices/'.$this->device->id.'?section=measurement')->assertOk();
        self::assertSame(2, substr_count($response->getContent(), 'value="" data-increment="1" required'));
        $this->assertDatabaseCount('device_commands', 0);
    }
}
