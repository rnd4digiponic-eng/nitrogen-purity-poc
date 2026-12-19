<?php

namespace Tests\Feature;

use App\Domain\Fleet\Device;
use App\Domain\Identity\User;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\DeviceMessage;
use App\Domain\Tenancy\Owner;
use App\Support\CalibrationPresentation;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class CalibrationWorkbenchTest extends TestCase
{
    use RefreshDatabase;

    private Device $device;

    protected function setUp(): void
    {
        parent::setUp(); $this->withoutVite(); $this->seed();
        $owner = Owner::create(['code'=>'cal-test','name'=>'Calibration test','status'=>'active']);
        $this->device = Device::factory()->create(['current_owner_id'=>$owner->id]);
        $this->device->state()->create(['online_status'=>'online','fsm'=>'idle']);
    }

    private function login(array $permissions): void
    {
        $user = User::create(['name'=>'Calibration operator','email'=>'cal@example.test','password'=>'test-only','status'=>'active','must_change_password'=>false]);
        $user->owners()->attach($this->device->current_owner_id);
        $role = DB::table('roles')->insertGetId(['name'=>'calibration-test','scope_type'=>'owner','description'=>'Test']);
        foreach (DB::table('permissions')->whereIn('key',$permissions)->pluck('id') as $id) DB::table('role_permissions')->insert(['role_id'=>$role,'permission_id'=>$id]);
        DB::table('user_roles')->insert(['user_id'=>$user->id,'role_id'=>$role,'owner_id'=>$this->device->current_owner_id]);
        $this->actingAs($user);
    }

    private function configuration(int $revision = 9, float $factor = 1.1): void
    {
        DB::table('device_configs')->updateOrInsert(['device_id'=>$this->device->id],['revision'=>$revision,'config'=>json_encode([
            'calibration'=>['factor'=>$factor,'method'=>'auto','auto_timeout_ms'=>231125,'min_idle_hours'=>96,'ambient_min_percent'=>19,'ambient_max_percent'=>21.5],
            'mqtt'=>['keepalive_seconds'=>13],
        ]),'hash'=>str_repeat('a',64),'synced_at'=>'2026-10-27 01:00:00']);
    }

    private function calibrationResult(string $status = 'completed'): DeviceMessage
    {
        $id = (string) Str::uuid();
        DeviceCommand::create(['message_id'=>$id,'device_id'=>$this->device->id,'name'=>'calibration.auto.start','payload'=>['data'=>[]],
            'wire_payload'=>'{}','payload_hash'=>str_repeat('b',64),'status'=>$status,'issued_at'=>now(),'expires_at'=>now()->addMinute(),'actor_type'=>'system']);
        return DeviceMessage::create(['device_id'=>$this->device->id,'message_id'=>$id,'topic_kind'=>'response','message_stage'=>'terminal','name'=>'calibration.auto.start',
            'status'=>$status,'payload'=>['data'=>['new_factor'=>1.2,'previous_factor'=>1.1,'method'=>'auto','config_revision'=>10,'stable_raw_oxygen_percent'=>17.45]],
            'payload_hash'=>str_repeat('c',64),'received_at'=>'2026-10-27 02:00:00']);
    }

    public function test_calibrator_receives_only_relevant_defaults_without_full_configuration_permission(): void
    {
        $this->configuration(); $this->login(['devices.view','calibration.auto']);
        $url='/devices/'.$this->device->id.'?section=calibration';
        $this->get($url)->assertOk()->assertSee('Kondisi kalibrasi')->assertSee('value="231.125"',false)
            ->assertSee('data-calibration-form="auto"',false)->assertDontSee('data-calibration-form="manual"',false)
            ->assertDontSee('value="120000"',false);
        $this->getJson($url.'&panels=1')->assertOk()->assertJsonPath('calibration.timeout_seconds',231.125)
            ->assertJsonPath('calibration.settings.min_idle_hours',96)->assertJsonPath('config',null)->assertDontSee('keepalive_seconds');
        $this->assertDatabaseCount('device_commands',0);
    }

    public function test_missing_configuration_is_not_replaced_with_an_invented_default(): void
    {
        $this->login(['devices.view','calibration.manual','calibration.auto']);
        $this->getJson('/devices/'.$this->device->id.'?section=calibration&panels=1')->assertOk()
            ->assertJsonPath('calibration.timeout_seconds',null)->assertJsonPath('calibration.factor',null)->assertJsonPath('calibration.settings',[]);
    }

    public function test_completed_result_supersedes_old_config_without_recalculating_an_old_sensor_sample(): void
    {
        $this->configuration(); $result=$this->calibrationResult();
        $sample=new DeviceMessage(['name'=>'sensor.read','payload'=>['data'=>['oxygen_raw_percent'=>20,'oxygen_calibrated_percent'=>22,'calibration_factor'=>1.1]],'received_at'=>'2026-10-27 01:30:00']);
        $data=app(CalibrationPresentation::class)->forDevice($this->device,['sensor'=>$sample]);
        self::assertEquals(1.2,$data['factor']); self::assertEquals(1.1,$data['sample_factor']);
        self::assertSame(22,$data['sensor']['oxygen_calibrated_percent']); self::assertTrue($data['sensor_before_calibration']);
        self::assertSame($result->message_id,$data['last_result']['message_id']);
        $this->configuration(11,1.3);
        self::assertEquals(1.3,app(CalibrationPresentation::class)->forDevice($this->device,['sensor'=>$sample])['factor']);
    }

    public function test_failed_result_cannot_replace_factor(): void
    {
        $this->configuration(); $this->calibrationResult('failed');
        $data=app(CalibrationPresentation::class)->forDevice($this->device,['sensor'=>null]);
        self::assertEquals(1.1,$data['factor']); self::assertNull($data['last_result']);
    }

    public function test_view_only_user_cannot_open_calibration_or_receive_its_context(): void
    {
        $this->configuration(); $this->login(['devices.view']);
        $this->get('/devices/'.$this->device->id.'?section=calibration')->assertForbidden();
        $this->getJson('/devices/'.$this->device->id.'?section=live&panels=1')->assertOk()->assertJsonPath('calibration',null);
    }

    public function test_calibration_actions_and_compact_context_do_not_expose_removed_navigation(): void
    {
        $this->configuration(); $this->login(['devices.view','devices.view_live','config.view','calibration.auto','calibration.manual']);
        $this->get('/devices/'.$this->device->id.'?section=calibration')->assertOk()
            ->assertSee('Baca sensor')->assertSee('Baca konfigurasi')->assertDontSee('Perbarui kondisi')
            ->assertSee('Hitung faktor')->assertSee('1.100000')->assertSee('20.95 %')
            ->assertSee('data-calibration-progress', false)->assertDontSee('Lihat pengaturan kalibrasi');
        $this->get('/devices/'.$this->device->id.'?section=config')->assertOk()
            ->assertDontSee('Buka Kalibrasi')->assertDontSee('Faktor dan metode hanya baca.')
            ->assertSee('Batas bawah O₂ mentah ambien')->assertSee('1.100000');
        $this->assertDatabaseCount('device_commands',0);
    }

    public function test_elapsed_context_uses_only_completed_measurements_and_explicit_utc(): void
    {
        $outlet=\App\Domain\Tenancy\Outlet::create(['owner_id'=>$this->device->current_owner_id,'code'=>'cal-outlet','name'=>'Calibration outlet','status'=>'active']);
        foreach (['completed'=>'2026-10-27 01:00:00','failed'=>'2026-10-27 03:00:00'] as $status => $completed) {
            \App\Domain\Measurement\Measurement::create(['id'=>(string) Str::uuid(), 'device_id'=>$this->device->id,
                'owner_id'=>$this->device->current_owner_id,'outlet_id'=>$outlet->id,'trigger'=>'dashboard','status'=>$status,'completed_at'=>$completed]);
        }
        $data=app(CalibrationPresentation::class)->forDevice($this->device,['sensor'=>null]);
        self::assertSame('2026-10-27T01:00:00+00:00',$data['last_measurement_at']);
        self::assertNull($data['sensor_at']);
    }
}
