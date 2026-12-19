<?php

namespace Tests\Feature;

use App\Application\CreateDeviceCommandService;
use App\Domain\Fleet\Device;
use App\Domain\Fleet\DeviceStateProjection;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestCase;

class CommandWirePayloadTest extends TestCase
{
    use RefreshDatabase;

    public function test_wire_is_immutable_encrypted_and_uses_object_data_and_milliseconds():void
    {
        Queue::fake();
        $device=Device::create(['hardware_id'=>'a1b2c3d4e5f6','name'=>'Test','status'=>'active']);
        DeviceStateProjection::create(['id'=>(string)Str::uuid(),'device_id'=>$device->id,'online_status'=>'online']);
        $service=app(CreateDeviceCommandService::class);
        $command=$service->create($device,'device.ping',[],'user','tester',60,'same-request');
        $wire=$command->wire_payload;
        self::assertStringContainsString('"data":{}',$wire);
        self::assertMatchesRegularExpression('/"issued_at":"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z"/',$wire);
        self::assertSame(hash('sha256',$wire),$command->payload_hash);
        self::assertSame($wire,$command->fresh()->wire_payload);
        self::assertNotSame($wire,DB::table('device_commands')->where('message_id',$command->message_id)->value('wire_payload'));
        self::assertArrayNotHasKey('wire_payload',$command->toArray());
        self::assertArrayNotHasKey('payload',$command->toArray());
        $device->state->update(['online_status'=>'offline']);
        self::assertSame($command->message_id,$service->create($device,'device.ping',[],'user','tester',60,'same-request')->message_id);
    }
}
