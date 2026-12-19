<?php

namespace Tests\Feature;

use App\Domain\Fleet\Device;
use App\Domain\Identity\User;
use App\Domain\Measurement\Measurement;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\DeviceMessage;
use App\Domain\Tenancy\Outlet;
use App\Domain\Tenancy\Owner;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestCase;

class ActivityHistoryTest extends TestCase
{
    use RefreshDatabase;

    private Device $device;
    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite(); $this->seed(); Queue::fake();
        $owner = Owner::create(['code'=>'history', 'name'=>'History', 'status'=>'active']);
        $outlet = Outlet::create(['owner_id'=>$owner->id, 'code'=>'history', 'name'=>'History']);
        $this->device = Device::factory()->create(['current_owner_id'=>$owner->id, 'current_outlet_id'=>$outlet->id]);
        $this->device->state()->create(['online_status'=>'online', 'fsm'=>'idle']);
        $this->user = User::create(['name'=>'History viewer', 'email'=>'history@example.test', 'password'=>'test-password', 'status'=>'active', 'must_change_password'=>false]);
        $this->user->owners()->attach($owner->id);
        DB::table('user_roles')->insert(['user_id'=>$this->user->id, 'role_id'=>DB::table('roles')->where('name','viewer')->value('id'), 'owner_id'=>$owner->id]);
        $this->actingAs($this->user);
    }

    private function command(string $name = 'measurement.start', array $attributes = []): DeviceCommand
    {
        return DeviceCommand::create(array_replace(['message_id'=>(string) Str::uuid(), 'device_id'=>$this->device->id, 'name'=>$name,
            'status'=>'completed', 'payload'=>['data'=>[]], 'wire_payload'=>'{}', 'payload_hash'=>str_repeat('a',64),
            'actor_type'=>'system', 'issued_at'=>now()->subMinute(), 'expires_at'=>now()->addMinute(), 'terminal_at'=>now()], $attributes));
    }

    private function measurement(array $attributes = []): Measurement
    {
        return Measurement::create(array_replace(['id'=>(string) Str::uuid(), 'device_id'=>$this->device->id, 'owner_id'=>$this->device->current_owner_id,
            'outlet_id'=>$this->device->current_outlet_id, 'trigger'=>'dashboard', 'status'=>'completed', 'quality'=>'stable',
            'nitrogen_percent_calculated'=>97.2, 'oxygen_calibrated_percent'=>2.8, 'completed_at'=>now()], $attributes));
    }

    private function url(string $query = ''): string
    {
        return '/devices/'.$this->device->id.'?section=history'.$query;
    }

    public function test_history_and_details_use_safe_alarm_copy_and_cancelled_presentation(): void
    {
        $alarm = (string) Str::uuid();
        DB::table('device_alarms')->insert(['alarm_id'=>$alarm, 'device_id'=>$this->device->id, 'code'=>'SENSOR_FRAME_TIMEOUT', 'severity'=>'error',
            'message'=>'Frame LuminOx optical secret', 'details'=>json_encode(['sensor'=>'LuminOx', 'password'=>'private-value']), 'raised_at'=>now(), 'cleared_at'=>now()]);
        $command = $this->command(attributes:['status'=>'failed', 'error_code'=>'MEASUREMENT_CANCELLED', 'error_message'=>'private-value LuminOx']);
        $this->measurement(['id'=>$command->message_id, 'status'=>'failed', 'quality'=>null, 'completed_at'=>null, 'terminal_error_code'=>'MEASUREMENT_CANCELLED']);
        $this->get($this->url())->assertOk()->assertSee('Dibatalkan')->assertSee('Pengukuran dibatalkan.')
            ->assertSee('Data sensor tidak diterima dalam batas waktu.')->assertSee('error')->assertSee('Pulih')
            ->assertDontSee('LuminOx')->assertDontSee('private-value')->assertDontSee('<th>Aksi</th>', false);
        $this->getJson($this->url('&activity_kind=alarm&activity_detail='.$alarm))->assertOk()
            ->assertJsonPath('id',$alarm)->assertJsonPath('kind','alarm')->assertDontSee('LuminOx')->assertDontSee('private-value');
        $detail = $this->getJson($this->url('&activity_kind=command&activity_detail='.$command->message_id))->assertOk()->json('html');
        self::assertStringContainsString('Dibatalkan',$detail);
        self::assertStringContainsString('failed',$detail);
        self::assertStringContainsString('MEASUREMENT_CANCELLED',$detail);
        self::assertStringNotContainsString('private-value',$detail);
        self::assertSame('failed',$command->fresh()->status);
        Queue::assertNothingPushed();
    }

    public function test_independent_pagination_and_filters_keep_older_records_accessible(): void
    {
        for ($i=0; $i<23; $i++) $this->command('sensor.read', ['created_at'=>now()->subMinutes($i)]);
        for ($i=0; $i<17; $i++) $this->measurement(['created_at'=>now()->subMinutes($i)]);
        $first = $this->get($this->url())->assertOk()->getContent();
        self::assertSame(20,substr_count($first,'data-activity-kind="command"'));
        self::assertSame(15,substr_count($first,'data-measurement-detail='));
        $second = $this->getJson($this->url('&panels=1&commands_page=2&measurements_page=2&command_name=sensor.read'))->assertOk()->json('panels.history');
        self::assertSame(3,substr_count($second,'data-activity-kind="command"'));
        self::assertSame(2,substr_count($second,'data-measurement-detail='));
        self::assertStringContainsString('command_name=sensor.read',$second);
        self::assertStringNotContainsString('panels=1',$second);
        $filtered = $this->get($this->url('&command_name=measurement.start'))->assertOk()->getContent();
        self::assertSame(0,substr_count($filtered,'data-activity-kind="command"'));
        $this->getJson($this->url('&command_name=invalid'))->assertUnprocessable();
        $this->getJson($this->url('&commands_page=0'))->assertUnprocessable();
    }

    public function test_date_boundaries_follow_explicit_timezone_and_failed_filter_excludes_cancelled(): void
    {
        $inside = $this->command(attributes:['issued_at'=>'2026-10-22 17:00:00', 'status'=>'failed', 'error_code'=>'MEASUREMENT_STABILITY_TIMEOUT']);
        $outside = $this->command(attributes:['issued_at'=>'2026-10-23 17:00:00', 'status'=>'failed', 'error_code'=>'MEASUREMENT_STABILITY_TIMEOUT']);
        $cancel = $this->command(attributes:['issued_at'=>'2026-10-23 10:00:00', 'status'=>'failed', 'error_code'=>'MEASUREMENT_CANCELLED']);
        $url = $this->url('&from=2026-10-23&to=2026-10-23&history_timezone=Asia%2FJakarta');
        $response = $this->get($url.'&command_status=failed')->assertOk();
        $response->assertSee('data-activity-detail="'.$inside->message_id.'"',false)
            ->assertDontSee('data-activity-detail="'.$outside->message_id.'"',false)
            ->assertDontSee('data-activity-detail="'.$cancel->message_id.'"',false);
        $this->get($url.'&command_status=cancelled')->assertOk()->assertSee($cancel->message_id)->assertDontSee($inside->message_id);
        $this->getJson($this->url('&from=2026-10-24&to=2026-10-23'))->assertUnprocessable();
        $this->getJson($this->url('&history_timezone=invalid'))->assertUnprocessable();
    }

    public function test_operation_links_require_matching_device_name_and_target_ids(): void
    {
        foreach ([['measurement.start','measurement.cancel','measurement_id','cancelled_by_message_id'], ['sensor.stream.start','sensor.stream.stop','stream_id','stopped_by_message_id']] as [$startName,$stopName,$targetKey,$responseKey]) {
            $start = $this->command($startName);
            $stop = $this->command($stopName,['payload'=>['data'=>[$targetKey=>$start->message_id, 'reason'=>'private-value']]]);
            DeviceMessage::create(['device_id'=>$this->device->id, 'message_id'=>$start->message_id, 'topic_kind'=>'response', 'message_stage'=>'terminal',
                'name'=>$startName, 'status'=>'completed', 'payload'=>['data'=>[$responseKey=>$stop->message_id]], 'payload_hash'=>str_repeat('b',64), 'received_at'=>now()]);
            $startDetail = $this->getJson($this->url('&activity_kind=command&activity_detail='.$start->message_id))->assertOk()->json('html');
            self::assertStringContainsString($stop->message_id,$startDetail);
            $stopDetail = $this->getJson($this->url('&activity_kind=command&activity_detail='.$stop->message_id))->assertOk()->json('html');
            self::assertStringContainsString($start->message_id,$stopDetail);
            self::assertStringNotContainsString('private-value',$stopDetail);
            $stop->update(['payload'=>['data'=>[$targetKey=>(string) Str::uuid()]]]);
            $detail = $this->getJson($this->url('&activity_kind=command&activity_detail='.$start->message_id))->assertOk()->json('html');
            self::assertStringNotContainsString('Operasi terkait',$detail);
        }
        $outside = Device::factory()->create();
        $otherCommand = $this->command(attributes:['device_id'=>$outside->id]);
        $this->getJson($this->url('&activity_kind=command&activity_detail='.$otherCommand->message_id))->assertNotFound();
        $this->getJson('/devices/'.$outside->id.'?activity_kind=command&activity_detail='.$otherCommand->message_id)->assertNotFound();
        $this->getJson($this->url('&activity_kind=alarm&activity_detail='.(string) Str::uuid()))->assertNotFound();
        $this->getJson($this->url('&activity_kind=command&activity_detail=invalid'))->assertUnprocessable();
    }

    public function test_filters_do_not_hide_active_pressure_summary_and_time_does_not_invent_completion(): void
    {
        DB::table('device_alarms')->insert(['alarm_id'=>(string) Str::uuid(), 'device_id'=>$this->device->id, 'code'=>'PRESSURE_OVER_LIMIT', 'severity'=>'critical', 'raised_at'=>now(), 'latched'=>true]);
        $m = $this->measurement(['status'=>'cancelled','completed_at'=>null]);
        $this->get($this->url('&alarm_state=cleared'))->assertOk()->assertSee('Tekanan berlebih')->assertSee('Diminta');
        $this->command(attributes:['message_id'=>$m->id,'status'=>'failed','error_code'=>'MEASUREMENT_CANCELLED']);
        $this->get($this->url())->assertOk()->assertSee('Status terakhir')->assertSee('Respons akhir');
        $this->command('sensor.read', ['status'=>'terminal_timeout']);
        $this->get($this->url())->assertOk()->assertSee('Batas tunggu berakhir')->assertSee('Belum ada respons akhir');
    }

    public function test_pending_actions_only_appear_for_users_with_the_corresponding_permission(): void
    {
        $this->command('sensor.stream.start', ['status'=>'accepted', 'terminal_at'=>null]);
        $this->measurement(['status'=>'active', 'quality'=>null, 'completed_at'=>null]);
        $this->get($this->url())->assertOk()->assertDontSee('<th>Aksi</th>',false)
            ->assertDontSee('data-endpoint="/api/v1/devices/'.$this->device->id.'/sensor-stream"',false);
        DB::table('user_roles')->insert(['user_id'=>$this->user->id, 'role_id'=>DB::table('roles')->where('name','superadmin')->value('id')]);
        $this->actingAs($this->user->fresh());
        $this->get($this->url())->assertOk()->assertSee('<th>Aksi</th>',false)
            ->assertSee('data-endpoint="/api/v1/devices/'.$this->device->id.'/sensor-stream"',false)
            ->assertSee('Batalkan pengukuran aktif?');
        Queue::assertNothingPushed();
    }

    private function changeDetail(DeviceCommand $command): string
    {
        return $this->getJson($this->url('&activity_kind=command&activity_detail='.$command->message_id))
            ->assertOk()->assertHeader('Cache-Control', 'no-store, private')->json('html');
    }

    private function allowAllDetails(): void
    {
        DB::table('user_roles')->insert(['user_id'=>$this->user->id, 'role_id'=>DB::table('roles')->where('name', 'superadmin')->value('id')]);
        $this->actingAs($this->user->fresh());
    }

    public function test_change_reason_and_actor_are_escaped_and_available_for_failed_attempts(): void
    {
        $this->user->update(['name'=>'Operator <b>uji</b>']);
        foreach (['queued', 'completed', 'failed', 'rejected', 'expired', 'terminal_timeout'] as $status) {
            $command = $this->command('config.update', ['status'=>$status, 'actor_type'=>'user', 'actor_id'=>$this->user->id,
                'payload'=>['data'=>['reason'=>'Periksa <script>alert(1)</script>', 'changes'=>[]]]]);
            $html = $this->changeDetail($command);
            self::assertStringContainsString('Operator &lt;b&gt;uji&lt;/b&gt;', $html);
            self::assertStringContainsString('Periksa &lt;script&gt;', $html);
            self::assertStringNotContainsString('<script>', $html);
            self::assertStringNotContainsString('Hasil kalibrasi', $html);
        }
        $old = $this->command('config.update', ['actor_type'=>'user', 'actor_id'=>(string) Str::uuid()]);
        $html = $this->changeDetail($old);
        self::assertStringContainsString('Pengguna tidak tersedia', $html);
        self::assertStringContainsString('Tidak tercatat', $html);
        Queue::assertNothingPushed();
    }

    public function test_configuration_detail_uses_requested_values_and_known_fields_only(): void
    {
        $command = $this->command('config.update', ['payload'=>['data'=>['reason'=>'Sesuaikan pengukuran', 'changes'=>[
            ['path'=>'measurement.default_timeout_ms', 'value'=>125000],
            ['path'=>'mqtt.password', 'value'=>'hidden-secret'],
        ]]]]);
        self::assertStringNotContainsString('125 detik', $this->changeDetail($command));
        $this->allowAllDetails();
        DB::table('device_configs')->insert(['device_id'=>$this->device->id, 'revision'=>100,
            'config'=>json_encode(['measurement'=>['default_timeout_ms'=>999000]]), 'hash'=>str_repeat('c', 64), 'synced_at'=>now()]);
        $html = $this->changeDetail($command);
        self::assertStringContainsString('Parameter yang diminta', $html);
        self::assertStringContainsString('Batas waktu pengukuran', $html);
        self::assertStringContainsString('125 detik', $html);
        self::assertStringNotContainsString('999 detik', $html);
        self::assertStringNotContainsString('hidden-secret', $html);
        self::assertStringNotContainsString('mqtt.password', $html);
    }

    public function test_wifi_password_never_leaks_and_ssid_requires_secret_permission(): void
    {
        $command = $this->command('wifi.config.update', ['status'=>'failed', 'payload'=>['data'=>[
            'reason'=>'Ganti jaringan', 'slot'=>'backup', 'enabled'=>true, 'ssid'=>'Private-network-name',
            'password'=>'Never-render-this-password', 'verify_timeout_ms'=>60000,
        ]]]);
        $html = $this->changeDetail($command);
        self::assertStringContainsString('Ganti jaringan', $html);
        self::assertStringContainsString('Perubahan password diminta', $html);
        self::assertStringNotContainsString('Password diubah', $html);
        self::assertStringNotContainsString('Never-render-this-password', $html);
        self::assertStringNotContainsString('Private-network-name', $html);
        $this->allowAllDetails();
        $command->update(['status'=>'completed']);
        $html = $this->changeDetail($command);
        self::assertStringContainsString('Private-network-name', $html);
        self::assertStringContainsString('Password diubah', $html);
        self::assertStringContainsString('60 detik', $html);
        self::assertStringNotContainsString('Never-render-this-password', $html);
        $data = $command->payload;
        unset($data['data']['password']);
        $command->update(['payload'=>$data]);
        self::assertStringNotContainsString('Password diubah', $this->changeDetail($command));
    }

    public function test_calibration_results_require_matching_completed_operation_and_device(): void
    {
        $this->allowAllDetails();
        foreach (['calibration.auto.start', 'calibration.manual.apply'] as $name) {
            $command = $this->command($name, ['payload'=>['data'=>['reason'=>'Pemeriksaan rutin', 'factor'=>1.095139,
                'timeout_ms'=>120000, 'target_oxygen_percent'=>20.95]]]);
            DB::table('calibrations')->insert(['id'=>$command->message_id, 'device_id'=>$this->device->id,
                'method'=>$name === 'calibration.auto.start' ? 'auto' : 'manual', 'previous_factor'=>1.1, 'new_factor'=>1.095139,
                'raw_reference'=>19.13, 'received_at'=>now()]);
            $html = $this->changeDetail($command);
            self::assertStringContainsString('Pemeriksaan rutin', $html);
            self::assertStringContainsString('1.100000 → 1.095139', $html);
            self::assertStringContainsString('19.13 %', $html);
            $command->update(['status'=>'failed']);
            self::assertStringNotContainsString('Hasil kalibrasi', $this->changeDetail($command));
            $command->update(['status'=>'completed']);
            $other = Device::factory()->create();
            DB::table('calibrations')->where('id', $command->message_id)->update(['device_id'=>$other->id]);
            self::assertStringNotContainsString('Hasil kalibrasi', $this->changeDetail($command));
        }
        Queue::assertNothingPushed();
    }
}
