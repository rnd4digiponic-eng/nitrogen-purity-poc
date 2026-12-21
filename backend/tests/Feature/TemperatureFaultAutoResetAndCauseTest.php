<?php

namespace Tests\Feature;

use App\Domain\Fleet\Device;
use App\Domain\Identity\User;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\DeviceMessage;
use App\Domain\Tenancy\Outlet;
use App\Domain\Tenancy\Owner;
use App\Jobs\PublishDeviceCommand;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class TemperatureFaultAutoResetAndCauseTest extends TestCase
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

        $owner = Owner::create(['code' => 'temp-owner', 'name' => 'Temp Owner', 'status' => 'active']);
        $outlet = Outlet::create(['owner_id' => $owner->id, 'code' => 'temp-outlet', 'name' => 'Temp Outlet', 'status' => 'active']);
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
            'name' => 'Temp Tester',
            'email' => 'temptester@example.test',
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

    private function recordEvent(string $name, array $data, int $sequence, int $uptimeMs = 1000, $receivedAt = null): DeviceMessage
    {
        $ts = $receivedAt ?? now('UTC');

        return DeviceMessage::create([
            'device_id' => $this->device->id,
            'message_id' => (string) Str::uuid(),
            'topic_kind' => 'event',
            'message_stage' => 'event',
            'name' => $name,
            'boot_id' => $this->bootId,
            'sequence' => $sequence,
            'connection_seq' => 1,
            'payload' => ['uptime_ms' => $uptimeMs, 'data' => $data],
            'payload_hash' => str_repeat('a', 64),
            'occurred_at' => $ts,
            'received_at' => $ts,
        ]);
    }

    private function seedActiveTimeoutAlarm(bool $latched = true, string $code = 'SENSOR_FRAME_TIMEOUT', $raisedAt = null): string
    {
        $alarmId = (string) Str::uuid();
        $ts = $raisedAt ?? now('UTC');
        DB::table('device_alarms')->insert([
            'alarm_id' => $alarmId,
            'device_id' => $this->device->id,
            'code' => $code,
            'severity' => $code === 'PRESSURE_OVER_LIMIT' ? 'critical' : 'error',
            'message' => 'Alarm test',
            'details' => json_encode([]),
            'raised_at' => $ts,
            'cleared_at' => null,
            'latched' => $latched,
            'created_at' => $ts,
            'updated_at' => $ts,
        ]);

        return $alarmId;
    }

    private function seedRecoveredTempCycle($baseTime): void
    {
        $this->seedActiveTimeoutAlarm(true, 'SENSOR_FRAME_TIMEOUT', $baseTime);
        $this->recordEvent('sensor.connection_lost', ['frame_timeout_ms' => 2500, 'last_frame_age_ms' => 2520], 10, 10000, $baseTime);
        $this->recordEvent('sensor.error', [
            'code' => 'LUMINOX_VALUE_OUT_OF_RANGE',
            'consecutive_count' => 3,
            'raw_frame' => 'O 0179.2 T +45.1 P 0954 % 018.77 e 0000',
        ], 11, 10050, $baseTime);
        $this->recordEvent('alarm.raised', [
            'code' => 'SENSOR_FRAME_TIMEOUT',
            'severity' => 'error',
            'latched' => true,
        ], 12, 10060, $baseTime);
        $this->recordEvent('sensor.connection_restored', [
            'downtime_ms' => 3500,
            'sensor_status' => '0000',
        ], 13, 13560, $baseTime);
    }

    public function test_safety_and_alarm_views_show_temperature_cause_without_vendor_name_or_raw_frame(): void
    {
        $now = now('UTC');
        $alarmId = $this->seedActiveTimeoutAlarm(true, 'SENSOR_FRAME_TIMEOUT', $now);
        $this->recordEvent('sensor.error', [
            'code' => 'LUMINOX_VALUE_OUT_OF_RANGE',
            'consecutive_count' => 3,
            'raw_frame' => 'O 0179.2 T +45.1 P 0954 % 018.77 e 0000',
        ], 11, 10050, $now);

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
            ->assertDontSee('O 0179.2');

        $this->get('/devices/'.$this->device->id.'?section=history')
            ->assertOk()
            ->assertSee('Data sensor tidak diterima dalam batas waktu.')
            ->assertSee($expectedCause)
            ->assertDontSee('LuminOx')
            ->assertDontSee('O 0179.2');

        $detail = $this->getJson('/devices/'.$this->device->id.'?section=history&activity_kind=alarm&activity_detail='.$alarmId)
            ->assertOk()
            ->json('html');
        self::assertStringContainsString($expectedCause, $detail);
        self::assertStringNotContainsString('LuminOx', $detail);
        self::assertStringNotContainsString('O 0179.2', $detail);
    }

    public function test_auto_reset_does_nothing_when_feature_flag_is_disabled(): void
    {
        $this->travelTo(\Carbon\CarbonImmutable::parse('2026-12-21T05:30:00Z'));
        config(['nitropurity.auto_reset_temp_range_fault' => false]);
        $this->seedRecoveredTempCycle(now('UTC')->subMinutes(5));

        $this->artisan('faults:auto-reset-temperature')->assertSuccessful();

        self::assertSame(0, DeviceCommand::where('name', 'fault.reset')->count());
        Queue::assertNothingPushed();
    }

    public function test_auto_reset_waits_for_debounce_then_dispatches_once_with_audit(): void
    {
        $t0 = \Carbon\CarbonImmutable::parse('2026-12-21T05:30:00Z');
        $this->travelTo($t0);
        config([
            'nitropurity.auto_reset_temp_range_fault' => true,
            'nitropurity.auto_reset_temp_range_debounce_seconds' => 60,
            'nitropurity.auto_reset_temp_range_max_celsius' => 60.0,
        ]);
        $this->seedRecoveredTempCycle($t0);

        $this->travel(30)->seconds();
        $this->artisan('faults:auto-reset-temperature')->assertSuccessful();
        self::assertSame(0, DeviceCommand::where('name', 'fault.reset')->count());

        $this->travel(35)->seconds();
        $this->artisan('faults:auto-reset-temperature')->assertSuccessful();

        $commands = DeviceCommand::where('device_id', $this->device->id)->where('name', 'fault.reset')->get();
        self::assertCount(1, $commands);
        self::assertSame('system', $commands[0]->actor_type);
        self::assertSame(['SENSOR_FRAME_TIMEOUT'], $commands[0]->payload['data']['fault_codes']);
        self::assertSame('auto_reset_sensor_temp_recovered', $commands[0]->payload['data']['reason']);
        Queue::assertPushed(PublishDeviceCommand::class, 1);

        $audit = DB::table('audit_logs')->where('action', 'device.fault_auto_reset_requested')->first();
        self::assertNotNull($audit);
        self::assertSame($this->device->id, $audit->device_id);
        self::assertSame('scheduler', $audit->actor_type);
        $after = json_decode($audit->after, true);
        self::assertEquals(45.1, $after['observed_temperature_c']);

        $this->artisan('faults:auto-reset-temperature')->assertSuccessful();
        self::assertSame(1, DeviceCommand::where('device_id', $this->device->id)->where('name', 'fault.reset')->count());
        Queue::assertPushed(PublishDeviceCommand::class, 1);
    }

    public function test_auto_reset_never_triggers_when_pressure_alarm_is_also_active(): void
    {
        $t0 = \Carbon\CarbonImmutable::parse('2026-12-21T05:30:00Z');
        $this->travelTo($t0);
        config(['nitropurity.auto_reset_temp_range_fault' => true]);
        $this->seedRecoveredTempCycle($t0->subMinutes(5));
        $this->seedActiveTimeoutAlarm(true, 'PRESSURE_OVER_LIMIT', $t0->subMinutes(5));

        $this->artisan('faults:auto-reset-temperature')->assertSuccessful();

        self::assertSame(0, DeviceCommand::where('name', 'fault.reset')->count());
    }

    public function test_auto_reset_never_triggers_for_true_cable_disconnect_without_sensor_error(): void
    {
        $t0 = \Carbon\CarbonImmutable::parse('2026-12-21T05:30:00Z');
        $this->travelTo($t0);
        config(['nitropurity.auto_reset_temp_range_fault' => true]);
        $past = $t0->subMinutes(5);
        $this->seedActiveTimeoutAlarm(true, 'SENSOR_FRAME_TIMEOUT', $past);
        $this->recordEvent('sensor.connection_lost', ['frame_timeout_ms' => 2500, 'last_frame_age_ms' => 2520], 10, 10000, $past);
        $this->recordEvent('alarm.raised', ['code' => 'SENSOR_FRAME_TIMEOUT', 'severity' => 'error', 'latched' => true], 11, 10010, $past);
        $this->recordEvent('sensor.connection_restored', ['downtime_ms' => 5000, 'sensor_status' => '0000'], 12, 15010, $past);

        $this->artisan('faults:auto-reset-temperature')->assertSuccessful();

        self::assertSame(0, DeviceCommand::where('name', 'fault.reset')->count());
    }

    public static function unsafeErrorPayloads(): array
    {
        return [
            'status error' => ['LUMINOX_STATUS_ERROR', 'O 0179.2 T +35.0 P 0954 % 018.77 e 0001'],
            'temp above 60C' => ['LUMINOX_VALUE_OUT_OF_RANGE', 'O 0179.2 T +60.5 P 0954 % 018.77 e 0000'],
            'pressure out of range' => ['LUMINOX_VALUE_OUT_OF_RANGE', 'O 0179.2 T +45.1 P 1250 % 018.77 e 0000'],
            'nonzero status in value out of range' => ['LUMINOX_VALUE_OUT_OF_RANGE', 'O 0179.2 T +45.1 P 0954 % 018.77 e 0004'],
        ];
    }

    #[DataProvider('unsafeErrorPayloads')]
    public function test_auto_reset_never_triggers_for_status_error_or_temp_above_60c_or_pressure_out_of_range(
        string $errorCode,
        string $rawFrame,
    ): void {
        $t0 = \Carbon\CarbonImmutable::parse('2026-12-21T05:30:00Z');
        $this->travelTo($t0);
        config(['nitropurity.auto_reset_temp_range_fault' => true]);
        $past = $t0->subMinutes(5);
        $this->seedActiveTimeoutAlarm(true, 'SENSOR_FRAME_TIMEOUT', $past);
        $this->recordEvent('sensor.connection_lost', ['frame_timeout_ms' => 2500, 'last_frame_age_ms' => 2520], 10, 10000, $past);
        $this->recordEvent('sensor.error', [
            'code' => $errorCode,
            'consecutive_count' => 3,
            'raw_frame' => $rawFrame,
        ], 11, 10050, $past);
        $this->recordEvent('alarm.raised', ['code' => 'SENSOR_FRAME_TIMEOUT', 'severity' => 'error', 'latched' => true], 12, 10060, $past);
        $this->recordEvent('sensor.connection_restored', ['downtime_ms' => 3500, 'sensor_status' => '0000'], 13, 13560, $past);

        $this->artisan('faults:auto-reset-temperature')->assertSuccessful();

        self::assertSame(0, DeviceCommand::where('name', 'fault.reset')->count());
    }

    public function test_auto_reset_never_triggers_if_new_error_occurred_after_restoration(): void
    {
        $t0 = \Carbon\CarbonImmutable::parse('2026-12-21T05:30:00Z');
        $this->travelTo($t0);
        config(['nitropurity.auto_reset_temp_range_fault' => true]);
        $past = $t0->subMinutes(5);
        $this->seedRecoveredTempCycle($past);
        $this->recordEvent('sensor.error', [
            'code' => 'LUMINOX_VALUE_OUT_OF_RANGE',
            'consecutive_count' => 3,
            'raw_frame' => 'O 0179.2 T +45.2 P 0954 % 018.77 e 0000',
        ], 15, 16000, $past->addSeconds(5));

        $this->artisan('faults:auto-reset-temperature')->assertSuccessful();

        self::assertSame(0, DeviceCommand::where('name', 'fault.reset')->count());
    }
}

