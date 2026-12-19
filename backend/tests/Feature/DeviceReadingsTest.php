<?php

namespace Tests\Feature;

use App\Application\CreateDeviceCommandService;
use App\Application\DeviceDashboardReadings;
use App\Domain\Fleet\Device;
use App\Domain\Fleet\DeviceStateProjection;
use App\Domain\Messaging\IncomingMessageProcessor;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestCase;

class DeviceReadingsTest extends TestCase
{
    use RefreshDatabase;

    public function test_read_sensor_updates_projection_and_identifies_repeated_values_as_new_readings(): void
    {
        Queue::fake();
        $device = Device::factory()->create();
        $boot = (string) Str::uuid();
        DeviceStateProjection::create(['id'=>(string) Str::uuid(), 'device_id'=>$device->id, 'boot_id'=>$boot, 'online_status'=>'online', 'fsm'=>'idle']);
        $first = $this->read($device, $boot, 5000, 970);
        $this->travel(2)->seconds();
        $second = $this->read($device, $boot, 7000, 970);
        self::assertSame(970, $device->state->fresh()->sensor['pressure_mbar']);
        $reading = app(DeviceDashboardReadings::class)->forDevice($device->fresh('state'))['sensor'];
        self::assertSame($second->message_id, $reading->message_id);
        self::assertNotSame($first->message_id, $reading->message_id);
        self::assertSame(now()->format('Y-m-d H:i:s'), $reading->received_at->format('Y-m-d H:i:s'));
    }

    public function test_delayed_read_cannot_replace_newer_sensor_or_current_boot(): void
    {
        Queue::fake();
        $device = Device::factory()->create();
        $boot = (string) Str::uuid();
        DeviceStateProjection::create(['id'=>(string) Str::uuid(), 'device_id'=>$device->id, 'boot_id'=>$boot, 'online_status'=>'online', 'fsm'=>'idle']);
        $current = $this->read($device, $boot, 9000, 1013);
        $late = $this->read($device, $boot, 5000, 970);
        $oldBoot = $this->read($device, (string) Str::uuid(), 12000, 980);
        self::assertSame('completed', $late->fresh()->status);
        self::assertSame('completed', $oldBoot->fresh()->status);
        self::assertSame(1013, $device->state->fresh()->sensor['pressure_mbar']);
        self::assertSame($boot, $device->state->fresh()->boot_id);
        self::assertSame($current->message_id, app(DeviceDashboardReadings::class)->forDevice($device->fresh('state'))['sensor']->message_id);
    }

    public function test_old_boot_snapshot_closes_command_without_regressing_current_boot(): void
    {
        Queue::fake();
        $device = Device::factory()->create();
        $boot = (string) Str::uuid();
        DeviceStateProjection::create(['id'=>(string) Str::uuid(), 'device_id'=>$device->id, 'boot_id'=>$boot, 'online_status'=>'online', 'fsm'=>'idle']);
        $command = app(CreateDeviceCommandService::class)->create($device, 'device.snapshot.read', [], 'system', $device->id);
        $payload = json_decode(file_get_contents(base_path('../contracts/mqtt/fixtures/valid/response.device.snapshot.read.completed.json')),true);
        $payload['message_id'] = $command->message_id;
        $payload['data'] = (object) $payload['data'];
        app(IncomingMessageProcessor::class)->handle("nitropurity/{$device->hardware_id}/response",json_encode($payload));
        self::assertSame('completed',$command->fresh()->status);
        self::assertSame($boot,$device->state->fresh()->boot_id);
        self::assertNull(app(DeviceDashboardReadings::class)->forDevice($device->fresh('state'))['snapshot']);
    }

    public function test_stream_updates_values_without_erasing_complete_read_metadata(): void
    {
        Queue::fake();
        $device = Device::factory()->create(); $boot = (string) Str::uuid();
        DeviceStateProjection::create(['device_id'=>$device->id, 'boot_id'=>$boot, 'online_status'=>'online', 'fsm'=>'idle']);
        $full = $this->read($device, $boot, 9000, 970);
        $payload = json_decode(file_get_contents(base_path('../contracts/mqtt/fixtures/valid/event.sensor.stream.sample.json')), true);
        $payload['boot_id']=$boot; $payload['uptime_ms']=10000; $payload['data']['pressure_mbar']=1000;
        app(IncomingMessageProcessor::class)->handle("nitropurity/{$device->hardware_id}/event", json_encode($payload));
        $readings=app(DeviceDashboardReadings::class)->forDevice($device->fresh('state'));
        self::assertSame(1000, $readings['sensor']->payload['data']['pressure_mbar']);
        self::assertSame($full->message_id, $readings['metadata']->message_id);
        self::assertSame(1, $readings['metadata']->payload['data']['calibration_factor']);
        self::assertArrayNotHasKey('calibration_factor', $readings['sensor']->payload['data']);
        $latest=$this->read($device, $boot, 11000, 1001);
        self::assertSame($latest->message_id, app(DeviceDashboardReadings::class)->forDevice($device->fresh('state'))['sensor']->message_id);
    }

    public function test_valve_follows_newer_fsm_then_explicit_alarm_without_claiming_physical_feedback(): void
    {
        Queue::fake(); $device=Device::factory()->create(); $boot=(string) Str::uuid();
        DeviceStateProjection::create(['device_id'=>$device->id,'boot_id'=>$boot,'online_status'=>'online','fsm'=>'idle']);
        $payload=json_decode(file_get_contents(base_path('../contracts/mqtt/fixtures/valid/event.fsm.changed.json')),true);
        $payload['boot_id']=$boot; $payload['data']['from']='measurement_precheck'; $payload['data']['to']='measurement_sampling';
        app(IncomingMessageProcessor::class)->handle("nitropurity/{$device->hardware_id}/event",json_encode($payload));
        $valve=app(DeviceDashboardReadings::class)->forDevice($device->fresh('state'))['valve'];
        self::assertTrue($valve['open']); self::assertSame('fsm',$valve['basis']);
        \App\Domain\Messaging\DeviceMessage::create(['device_id'=>$device->id,'message_id'=>(string)Str::uuid(),
            'topic_kind'=>'event','message_stage'=>'event','name'=>'alarm.raised','boot_id'=>$boot,'received_at'=>now(),
            'payload_hash'=>str_repeat('a',64),'payload'=>['uptime_ms'=>6000,'data'=>['details'=>['solenoid_open'=>false]]]]);
        $valve=app(DeviceDashboardReadings::class)->forDevice($device->fresh('state'))['valve'];
        self::assertFalse($valve['open']); self::assertSame('reported',$valve['basis']);
    }

    public function test_delayed_snapshot_cannot_overwrite_newer_operation_state(): void
    {
        Queue::fake(); $device=Device::factory()->create(); $boot=(string) Str::uuid();
        DeviceStateProjection::create(['device_id'=>$device->id,'boot_id'=>$boot,'online_status'=>'online','fsm'=>'idle']);
        $event=json_decode(file_get_contents(base_path('../contracts/mqtt/fixtures/valid/event.fsm.changed.json')),true);
        $event['boot_id']=$boot; $event['uptime_ms']=10000;
        $event['data']['from']='measurement_precheck'; $event['data']['to']='measurement_sampling';
        app(IncomingMessageProcessor::class)->handle("nitropurity/{$device->hardware_id}/event",json_encode($event));
        $command=app(CreateDeviceCommandService::class)->create($device,'device.snapshot.read',[],'system',$device->id);
        $response=json_decode(file_get_contents(base_path('../contracts/mqtt/fixtures/valid/response.device.snapshot.read.completed.json')),true);
        $response['message_id']=$command->message_id; $response['boot_id']=$boot; $response['uptime_ms']=9000;
        $response['data']=['fsm'=>['state'=>'idle','solenoid_open'=>false,'active_operation_id'=>null]];
        app(IncomingMessageProcessor::class)->handle("nitropurity/{$device->hardware_id}/response",json_encode($response));
        self::assertSame('completed',$command->fresh()->status);
        self::assertSame('measurement_sampling',$device->state->fresh()->fsm);
        self::assertSame($event['data']['command_id'],$device->state->fresh()->active_operation_id);
        self::assertTrue(app(DeviceDashboardReadings::class)->forDevice($device->fresh('state'))['valve']['open']);
    }

    private function read(Device $device, string $boot, int $uptime, int $pressure)
    {
        $command = app(CreateDeviceCommandService::class)->create($device, 'sensor.read', ['max_age_ms'=>1000], 'system', $device->id);
        $payload = json_decode(file_get_contents(base_path('../contracts/mqtt/fixtures/valid/response.sensor.read.completed.json')), true);
        $payload['message_id'] = $command->message_id;
        $payload['boot_id'] = $boot;
        $payload['uptime_ms'] = $uptime;
        $payload['data']['pressure_mbar'] = $pressure;
        app(IncomingMessageProcessor::class)->handle("nitropurity/{$device->hardware_id}/response", json_encode($payload));
        return $command;
    }
}
