<?php

namespace Tests\Feature;

use App\Application\DeviceDashboardReadings;
use App\Domain\Fleet\Device;
use App\Domain\Identity\User;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\DeviceMessage;
use App\Support\SafetyPresentation;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestCase;

class SafetyDeviceToolsTest extends TestCase
{
    use RefreshDatabase;
    private Device $device;
    private User $user;

    protected function setUp(): void
    {
        parent::setUp(); $this->seed(); $this->withoutVite(); Queue::fake();
        $this->user=User::create(['name'=>'Tool operator','email'=>'tools@example.test','password'=>'test-password','status'=>'active','must_change_password'=>false]);
        DB::table('user_roles')->insert(['user_id'=>$this->user->id,'role_id'=>DB::table('roles')->where('name','superadmin')->value('id')]);
        $this->actingAs($this->user);
        $this->device=Device::factory()->create();
        $this->device->state()->create(['boot_id'=>(string) Str::uuid(),'online_status'=>'online','fsm'=>'idle']);
    }

    private function snapshot(array $data, int $uptime=100): DeviceMessage
    {
        $id=(string) Str::uuid();
        DeviceCommand::create(['message_id'=>$id,'device_id'=>$this->device->id,'name'=>'device.snapshot.read','status'=>'completed',
            'payload'=>['data'=>[]],'wire_payload'=>'{}','payload_hash'=>str_repeat('a',64),'actor_type'=>'system',
            'issued_at'=>now()->subMinute(),'expires_at'=>now()->addMinute()]);
        return DeviceMessage::create(['device_id'=>$this->device->id,'message_id'=>$id,'name'=>'device.snapshot.read',
            'topic_kind'=>'response','message_stage'=>'terminal','status'=>'completed','boot_id'=>$this->device->state->boot_id,
            'payload'=>['uptime_ms'=>$uptime,'data'=>$data],'payload_hash'=>str_repeat('a',64),'received_at'=>now()]);
    }

    public function test_ping_feedback_exposes_server_time_and_delivery_deadline_without_payload_secrets(): void
    {
        $this->travelTo(\Carbon\CarbonImmutable::parse('2026-11-03T01:00:00Z'));
        $this->device->state->update(['online_status'=>'offline']);
        $response=$this->postJson('/api/v1/devices/'.$this->device->id.'/ping',
            ['data'=>new \stdClass(),'ttl_seconds'=>15],['Idempotency-Key'=>(string) Str::uuid()]);
        $response->assertAccepted()->assertJsonPath('meta.server_time',now('UTC')->toISOString())
            ->assertJsonMissingPath('data.wire_payload')->assertJsonMissingPath('data.payload');
        $id=$response->json('data.message_id');
        DeviceCommand::whereKey($id)->update(['status'=>'published','published_at'=>now('UTC')]);
        $this->getJson('/api/v1/commands/'.$id)->assertOk()->assertJsonPath('data.status','published')
            ->assertJsonPath('meta.server_time',now('UTC')->toISOString());
        $panel=$this->getJson('/devices/'.$this->device->id.'?section=live&panels=1')->assertOk();
        self::assertSame(now('UTC')->toISOString(),$panel->json('serverTime'));
        $ping=$panel->json('toolCommands')['device.ping'];
        self::assertSame($id,$ping['message_id']);
        self::assertSame(15,(int) \Carbon\CarbonImmutable::parse($ping['issued_at'])->diffInSeconds(\Carbon\CarbonImmutable::parse($ping['expires_at'])));
        self::assertNotNull($ping['published_at']);
        self::assertArrayNotHasKey('payload',$ping);
        $this->get('/devices/'.$this->device->id.'?section=live')->assertOk()->assertSee('window.NP_SERVER_TIME=',false);
    }

    private function safety(): array
    {
        $device=$this->device->fresh('state');
        return app(SafetyPresentation::class)->forDevice($device,app(DeviceDashboardReadings::class)->forDevice($device));
    }

    public function test_safety_uses_complete_snapshot_pressure_and_eligibility_not_current_config(): void
    {
        $this->snapshot(['sensor'=>['pressure_mbar'=>961,'sensor_status'=>'0000','age_ms'=>300],
            'config'=>['pressure'=>['warning_mbar'=>1100,'trip_mbar'=>1150,'clear_mbar'=>1050,'trip_consecutive_samples'=>1,'clear_duration_ms'=>10000]],
            'fsm'=>['solenoid_open'=>false],
            'faults'=>['active'=>[['code'=>'PRESSURE_OVER_LIMIT','severity'=>'critical','latched'=>true,'reset_eligible'=>false,
                'details'=>['safe_duration_ms'=>5000,'required_duration_ms'=>10000,'password'=>'never-render']]]]]);
        $this->snapshot(['firmware'=>['version'=>'1.0.0']],200);
        DB::table('device_configs')->insert(['device_id'=>$this->device->id,'revision'=>9,'hash'=>str_repeat('b',64),
            'config'=>json_encode(['pressure'=>['warning_mbar'=>999]]),'synced_at'=>now()]);
        $safety=$this->safety();
        self::assertSame(1100,$safety['pressure']['warning_mbar']);
        self::assertFalse($safety['faults'][0]['eligible']);
        self::assertSame(5000,$safety['faults'][0]['safe_ms']);
        $page=$this->get('/devices/'.$this->device->id.'?section=safety')->assertOk();
        $page->assertSee('Gangguan aktif')->assertSee('Syarat reset belum terpenuhi.')->assertSee('1100 mbar absolute')
            ->assertDontSee('never-render')->assertDontSee('Hasil pembacaan sensor')->assertDontSee('>Baca sensor</button>',false)
            ->assertDontSee('select name="fault_codes"',false)->assertDontSee('999 mbar absolute');
        $this->getJson('/devices/'.$this->device->id.'?section=safety&panels=1')->assertOk()
            ->assertJsonPath('safety.sensor.pressure_mbar',961)->assertJsonPath('safety.faults.0.eligible',false);
        Queue::assertNothingPushed();
    }

    public function test_newer_events_override_snapshot_without_guessing_reset_eligibility(): void
    {
        $this->snapshot(['faults'=>['active'=>[['code'=>'PRESSURE_OVER_LIMIT','severity'=>'critical','latched'=>true,'reset_eligible'=>true]]]]);
        foreach ([['alarm.cleared','PRESSURE_OVER_LIMIT',200],['alarm.raised','SENSOR_FRAME_TIMEOUT',201]] as [$name,$code,$uptime]) {
            DeviceMessage::create(['device_id'=>$this->device->id,'message_id'=>(string) Str::uuid(),'name'=>$name,'topic_kind'=>'event',
                'message_stage'=>'event','boot_id'=>$this->device->state->boot_id,'payload'=>['uptime_ms'=>$uptime,
                    'data'=>['code'=>$code,'severity'=>'error','latched'=>true]],'payload_hash'=>str_repeat('d',64),'received_at'=>now()]);
        }
        $faults=$this->safety()['faults'];
        self::assertCount(1,$faults);self::assertSame('SENSOR_FRAME_TIMEOUT',$faults[0]['code']);self::assertNull($faults[0]['eligible']);
        $this->device->state()->update(['boot_id'=>(string) Str::uuid()]);
        self::assertFalse($this->safety()['known']);
    }

    public function test_empty_snapshot_and_missing_snapshot_have_distinct_states(): void
    {
        $url='/devices/'.$this->device->id.'?section=safety';
        $this->get($url)->assertOk()->assertSee('Kondisi gangguan belum terkonfirmasi.');
        $this->snapshot(['faults'=>['active'=>[]]]);
        $this->get($url)->assertOk()->assertSee('Tidak ada gangguan aktif yang tercatat.')->assertDontSee('Tinjau reset gangguan');
    }

    public function test_ping_can_be_queued_when_offline_and_restart_can_start_in_error(): void
    {
        $this->device->state()->update(['online_status'=>'offline']);
        $ping=$this->postJson('/api/v1/devices/'.$this->device->id.'/ping',['data'=>new \stdClass(),'ttl_seconds'=>15],['Idempotency-Key'=>(string) Str::uuid()]);
        $ping->assertAccepted()->assertJsonPath('data.name','device.ping');
        $this->device->state()->update(['online_status'=>'online','fsm'=>'error']);
        $restart=$this->postJson('/api/v1/devices/'.$this->device->id.'/restart',['data'=>['delay_ms'=>1500,'reason'=>'Maintenance'],'ttl_seconds'=>60],['Idempotency-Key'=>(string) Str::uuid()]);
        $restart->assertAccepted()->assertJsonPath('data.status','queued');
        $this->postJson('/api/v1/devices/'.$this->device->id.'/restart',['data'=>['delay_ms'=>1500,'reason'=>'Again'],'ttl_seconds'=>60],['Idempotency-Key'=>(string) Str::uuid()])->assertConflict();
        $id=$restart->json('data.message_id');
        $html=$this->getJson('/devices/'.$this->device->id.'?activity_kind=command&activity_detail='.$id)->assertOk()->json('html');
        self::assertStringContainsString('Maintenance',$html);self::assertStringContainsString('Tool operator',$html);
        $this->get('/devices/'.$this->device->id.'?section=history&command_name=device.restart')->assertOk()->assertSee('Mulai ulang perangkat');
    }

    public function test_controls_and_endpoints_require_permissions_and_device_scope(): void
    {
        $this->get('/devices/'.$this->device->id.'?section=live')->assertOk()->assertSee('Kontrol perangkat')->assertSee('Validasi online')->assertSee('Mulai ulang perangkat');
        DB::table('user_roles')->where('user_id',$this->user->id)->delete();
        $this->actingAs($this->user->fresh());
        $this->postJson('/api/v1/devices/'.$this->device->id.'/ping',['data'=>[]],['Idempotency-Key'=>(string) Str::uuid()])->assertForbidden();
        $this->postJson('/api/v1/devices/'.$this->device->id.'/restart',['data'=>['reason'=>'test','delay_ms'=>1500]],['Idempotency-Key'=>(string) Str::uuid()])->assertForbidden();
        $this->get('/devices/'.$this->device->id.'?section=safety')->assertNotFound();
    }

    public function test_restart_exception_does_not_relax_other_operations_or_busy_checks(): void
    {
        $this->device->state()->update(['fsm'=>'error']);
        $this->postJson('/api/v1/devices/'.$this->device->id.'/calibrations/manual',
            ['data'=>['factor'=>1.1,'reason'=>'test']],['Idempotency-Key'=>(string) Str::uuid()])->assertConflict();
        $this->device->state()->update(['fsm'=>'measurement_sampling','active_operation_id'=>(string) Str::uuid()]);
        $this->postJson('/api/v1/devices/'.$this->device->id.'/restart',
            ['data'=>['delay_ms'=>1500,'reason'=>'test']],['Idempotency-Key'=>(string) Str::uuid()])->assertConflict();
        $this->device->state()->update(['fsm'=>'restarting','active_operation_id'=>null]);
        $this->postJson('/api/v1/devices/'.$this->device->id.'/ping',
            ['data'=>new \stdClass(),'ttl_seconds'=>15],['Idempotency-Key'=>(string) Str::uuid()])->assertConflict();
        $this->device->update(['status'=>'inactive']);
        $this->device->state()->update(['fsm'=>'idle','online_status'=>'offline']);
        $this->postJson('/api/v1/devices/'.$this->device->id.'/ping',
            ['data'=>new \stdClass(),'ttl_seconds'=>15],['Idempotency-Key'=>(string) Str::uuid()])->assertConflict();
        $this->assertDatabaseCount('device_commands',0);
        Queue::assertNothingPushed();
    }

    public function test_safety_times_follow_message_provenance_even_when_received_times_match(): void
    {
        $this->freezeTime();
        $snapshot=$this->snapshot(['sensor'=>['pressure_mbar'=>963], 'fsm'=>['solenoid_open'=>false], 'faults'=>['active'=>[]]]);
        $safety=$this->safety();
        self::assertSame($snapshot->id,$safety['source_id']);
        self::assertFalse($safety['valve_separate_source']);
        self::assertNull($safety['fault_update_at']);
        $html=$this->getJson('/devices/'.$this->device->id.'?section=safety&panels=1')->assertOk()->json('panels.safety');
        self::assertSame(1,substr_count($html,'data-dashboard-time'));
        self::assertStringContainsString('-0.73 psi gauge (perkiraan)',$html);
        self::assertStringContainsString('asumsi atmosfer 1013.25 mbar',$html);

        $event=DeviceMessage::create(['device_id'=>$this->device->id,'message_id'=>(string) Str::uuid(),'name'=>'alarm.raised','topic_kind'=>'event',
            'message_stage'=>'event','boot_id'=>$this->device->state->boot_id,'payload'=>['uptime_ms'=>200,
                'data'=>['code'=>'PRESSURE_WARNING','severity'=>'warning','latched'=>false,'details'=>['solenoid_open'=>true]]],
            'payload_hash'=>str_repeat('e',64),'received_at'=>now()]);
        $safety=$this->safety();
        self::assertSame($snapshot->received_at->toIso8601String(),$safety['at']);
        self::assertSame($event->received_at->toIso8601String(),$safety['fault_update_at']);
        self::assertTrue($safety['valve_separate_source']);
        self::assertTrue($safety['valve']['open']);
        $html=$this->getJson('/devices/'.$this->device->id.'?section=safety&panels=1')->assertOk()->json('panels.safety');
        self::assertTrue($safety['valve_shares_fault_update']);
        self::assertStringContainsString('Event alarm dan valve · Diterima',$html);
        self::assertStringNotContainsString('Event valve · Diterima',$html);
        self::assertSame(2,substr_count($html,'data-dashboard-time'));

        DeviceMessage::create(['device_id'=>$this->device->id,'message_id'=>(string) Str::uuid(),'name'=>'fsm.changed','topic_kind'=>'event',
            'message_stage'=>'event','boot_id'=>$this->device->state->boot_id,'payload'=>['uptime_ms'=>250,'data'=>['to'=>'idle']],
            'payload_hash'=>str_repeat('f',64),'received_at'=>now()]);
        self::assertFalse($this->safety()['valve_shares_fault_update']);
        $html=$this->getJson('/devices/'.$this->device->id.'?section=safety&panels=1')->assertOk()->json('panels.safety');
        self::assertStringContainsString('Event alarm · Diterima',$html);
        self::assertStringContainsString('Event valve · Diterima',$html);
        self::assertStringContainsString('Berdasarkan status operasi',$html);

        $this->snapshot(['sensor'=>['pressure_mbar'=>970], 'fsm'=>['solenoid_open'=>false], 'faults'=>['active'=>[]]],300);
        self::assertNull($this->safety()['fault_update_at']);
        self::assertFalse($this->safety()['valve_separate_source']);
        Queue::assertNothingPushed();
    }

    public function test_gauge_example_is_signed_and_never_fabricated_for_missing_pressure(): void
    {
        self::assertSame('-0.73',SafetyPresentation::gaugeEstimate(963));
        self::assertSame('0.00',SafetyPresentation::gaugeEstimate(1013.25));
        self::assertSame('1.98',SafetyPresentation::gaugeEstimate(1150));
        foreach ([null,'',false,'unknown',INF,NAN,-1] as $invalid) self::assertNull(SafetyPresentation::gaugeEstimate($invalid));
        $this->snapshot(['faults'=>['active'=>[]]]);
        $this->get('/devices/'.$this->device->id.'?section=safety')->assertOk()->assertDontSee('psi gauge (perkiraan)')
            ->assertSee('warning: kondisi perlu diperhatikan.')->assertSee('error: gangguan fungsi atau pembacaan.')
            ->assertSee('critical: gangguan kritis, termasuk proteksi keselamatan.');
        foreach (['warning','error','critical'] as $level) self::assertSame($level,\App\Support\ActivityHistory::severity($level)[0]);
    }
}
