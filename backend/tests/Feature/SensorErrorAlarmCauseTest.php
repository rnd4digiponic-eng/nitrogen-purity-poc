<?php

namespace Tests\Feature;

use App\Domain\Fleet\Device;
use App\Domain\Identity\User;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\DeviceMessage;
use App\Domain\Tenancy\Outlet;
use App\Domain\Tenancy\Owner;
use App\Support\SensorErrorInspector;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestCase;

class SensorErrorAlarmCauseTest extends TestCase
{
    use RefreshDatabase;

    private Device $device;
    private User $user;
    private string $bootId;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        $this->withoutVite();
        Queue::fake();

        $owner = Owner::create(['code' => 'cause-owner', 'name' => 'Cause Owner', 'status' => 'active']);
        $outlet = Outlet::create(['owner_id' => $owner->id, 'code' => 'cause-outlet', 'name' => 'Cause Outlet', 'status' => 'active']);
        $this->bootId = (string) Str::uuid();
        $this->device = Device::factory()->create([
            'current_owner_id' => $owner->id,
            'current_outlet_id' => $outlet->id,
            'status' => 'active',
        ]);
        $this->device->state()->create([
            'boot_id' => $this->bootId,
            'online_status' => 'online',
            'fsm' => 'error',
            'solenoid_open' => false,
            'active_operation_id' => null,
        ]);

        $this->user = User::create([
            'name' => 'Cause Tester',
            'email' => 'causetester@example.test',
            'password' => 'test-password',
            'status' => 'active',
            'must_change_password' => false,
        ]);
        DB::table('user_roles')->insert([
            'user_id' => $this->user->id,
            'role_id' => DB::table('roles')->where('name', 'superadmin')->value('id'),
        ]);
        $this->actingAs($this->user);
    }

    public function test_safety_and_alarm_views_show_temperature_cause_without_vendor_name_or_raw_frame(): void
    {
        $now = now('UTC');
        $alarmId = (string) Str::uuid();
        DB::table('device_alarms')->insert([
            'alarm_id' => $alarmId,
            'device_id' => $this->device->id,
            'code' => 'SENSOR_FRAME_TIMEOUT',
            'severity' => 'error',
            'message' => 'Alarm test',
            'details' => json_encode([]),
            'raised_at' => $now,
            'cleared_at' => null,
            'latched' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        DeviceMessage::create([
            'device_id' => $this->device->id,
            'message_id' => (string) Str::uuid(),
            'topic_kind' => 'event',
            'message_stage' => 'event',
            'name' => 'sensor.error',
            'boot_id' => $this->bootId,
            'sequence' => 11,
            'connection_seq' => 1,
            'payload' => ['uptime_ms' => 10050, 'data' => [
                'code' => 'LUMINOX_VALUE_OUT_OF_RANGE',
                'consecutive_count' => 3,
                'raw_frame' => 'O 0179.2 T +45.1 P 0954 % 018.77 e 0000',
            ]],
            'payload_hash' => str_repeat('a', 64),
            'occurred_at' => $now,
            'received_at' => $now,
        ]);

        $snapId = (string) Str::uuid();
        DeviceCommand::create([
            'message_id' => $snapId,
            'device_id' => $this->device->id,
            'name' => 'device.snapshot.read',
            'status' => 'completed',
            'payload' => ['data' => []],
            'wire_payload' => '{}',
            'payload_hash' => str_repeat('b', 64),
            'actor_type' => 'system',
            'issued_at' => $now->copy()->subMinute(),
            'expires_at' => $now->copy()->addMinute(),
        ]);
        DeviceMessage::create([
            'device_id' => $this->device->id,
            'message_id' => $snapId,
            'name' => 'device.snapshot.read',
            'topic_kind' => 'response',
            'message_stage' => 'terminal',
            'status' => 'completed',
            'boot_id' => $this->bootId,
            'payload' => [
                'uptime_ms' => 20000,
                'data' => [
                    'faults' => ['active' => [[
                        'code' => 'SENSOR_FRAME_TIMEOUT',
                        'severity' => 'error',
                        'latched' => true,
                        'reset_eligible' => true,
                    ]]],
                    'sensor' => ['pressure_mbar' => 954, 'sensor_status' => '0000', 'age_ms' => 200],
                ],
            ],
            'payload_hash' => str_repeat('c', 64),
            'received_at' => $now,
        ]);

        $expectedCause = 'Terdeteksi suhu internal sensor 45.1 °C (melewati batas validasi 45.0 °C).';

        $this->get('/devices/'.$this->device->id.'?section=safety')
            ->assertOk()
            ->assertSee($expectedCause)
            ->assertDontSee('LuminOx')
            ->assertDontSee('optical')
            ->assertDontSee('O 0179.2');

        $this->get('/devices/'.$this->device->id.'?section=history')
            ->assertOk()
            ->assertSee('Data sensor tidak diterima dalam batas waktu.')
            ->assertSee($expectedCause)
            ->assertDontSee('LuminOx')
            ->assertDontSee('optical')
            ->assertDontSee('O 0179.2');

        $detail = $this->getJson('/devices/'.$this->device->id.'?section=history&activity_kind=alarm&activity_detail='.$alarmId)
            ->assertOk()
            ->json('html');
        self::assertStringContainsString($expectedCause, $detail);
        self::assertStringNotContainsString('LuminOx', $detail);
        self::assertStringNotContainsString('optical', $detail);
        self::assertStringNotContainsString('O 0179.2', $detail);
    }

    public function test_sensor_error_inspector_summarizes_other_sensor_error_kinds_safely(): void
    {
        $cases = [
            ['LUMINOX_VALUE_OUT_OF_RANGE', 'O 0179.2 T +61.0 P 0954 % 018.77 e 0000', 'Terdeteksi suhu internal sensor 61.0 °C (melewati batas operasi sensor).'],
            ['LUMINOX_VALUE_OUT_OF_RANGE', 'O 0179.2 T -1.5 P 0954 % 018.77 e 0000', 'Terdeteksi suhu internal sensor -1.5 °C (di bawah batas validasi 0.0 °C).'],
            ['LUMINOX_VALUE_OUT_OF_RANGE', 'O 0179.2 T +35.0 P 1250 % 018.77 e 0000', 'Pembacaan sensor berada di luar rentang validasi perangkat.'],
            ['LUMINOX_STATUS_ERROR', 'O 0179.2 T +35.0 P 0954 % 018.77 e 0001', 'Sensor melaporkan status gangguan internal.'],
            ['LUMINOX_INVALID_FRAME', 'O 0179.2 T +35.0', 'Format data dari sensor tidak valid.'],
        ];

        foreach ($cases as [$code, $rawFrame, $expectedSummary]) {
            $summary = SensorErrorInspector::summarizeSensorError($code, $rawFrame);
            self::assertNotNull($summary);
            self::assertSame($expectedSummary, $summary['summary']);
            self::assertStringNotContainsStringIgnoringCase('LuminOx', $summary['summary']);
            self::assertStringNotContainsString('O 0179.2', $summary['summary']);
        }
    }

    public function test_alarm_without_matching_sensor_error_keeps_default_description_only(): void
    {
        $now = now('UTC');
        $alarmId = (string) Str::uuid();
        DB::table('device_alarms')->insert([
            'alarm_id' => $alarmId,
            'device_id' => $this->device->id,
            'code' => 'SENSOR_FRAME_TIMEOUT',
            'severity' => 'error',
            'message' => 'Alarm test',
            'details' => json_encode([]),
            'raised_at' => $now,
            'cleared_at' => null,
            'latched' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $this->get('/devices/'.$this->device->id.'?section=history')
            ->assertOk()
            ->assertSee('Data sensor tidak diterima dalam batas waktu.')
            ->assertDontSee('Penyebab terdeteksi')
            ->assertDontSee('Terdeteksi suhu internal sensor');

        $detail = $this->getJson('/devices/'.$this->device->id.'?section=history&activity_kind=alarm&activity_detail='.$alarmId)
            ->assertOk()
            ->json('html');
        self::assertStringContainsString('Data sensor tidak diterima dalam batas waktu.', $detail);
        self::assertStringNotContainsString('Penyebab terdeteksi', $detail);
    }
}

