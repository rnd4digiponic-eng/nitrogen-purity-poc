<?php

namespace Tests\Feature;

use App\Domain\Fleet\Device;
use App\Domain\Identity\User;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Tenancy\Owner;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestCase;

class DashboardProjectionTest extends TestCase
{
    use RefreshDatabase;

    private User $user;
    private Device $device;

    protected function setUp(): void
    {
        parent::setUp(); $this->withoutVite(); $this->seed(); Queue::fake();
        $owner=Owner::create(['code'=>'projection','name'=>'Projection fixture','status'=>'active']);
        $this->device=Device::factory()->create(['current_owner_id'=>$owner->id]);
        $this->device->state()->create(['boot_id'=>(string) Str::uuid(),'online_status'=>'online','fsm'=>'idle']);
        $this->user=User::create(['name'=>'Fixture','email'=>'projection@example.test','password'=>'fixture-only','status'=>'active','must_change_password'=>false]);
        $this->user->owners()->attach($owner->id);
        DB::table('user_roles')->insert(['user_id'=>$this->user->id,'role_id'=>DB::table('roles')->where('name','superadmin')->value('id')]);
        $this->actingAs($this->user);
    }

    public function test_each_section_only_renders_its_visible_panels(): void
    {
        $expected=['live'=>['readings','history','status','stream'],'measurement'=>['readings','history','status','measurement-control'],
            'history'=>['history','status'],'config'=>['configuration','status'],'wifi'=>['status'],
            'calibration'=>['calibration-context','status'],'safety'=>['safety','history','status'],'ota'=>['deployments','status']];
        foreach($expected as $section=>$panels){
            $url='/devices/'.$this->device->id.'?section='.$section;
            $page=$this->get($url)->assertOk()->getContent();
            $response=$this->getJson($url.'&panels=1')->assertOk();
            self::assertSame($panels,array_keys($response->json('panels')));
            foreach($response->json('panels') as $html) if($html!=='') self::assertStringContainsString($html,$page);
            $response->assertJsonPath('context.fsm','idle')->assertJsonPath('cursor',0);
        }
        Queue::assertNothingPushed();
    }

    private function signal(?Device $device=null, int $after=0)
    {
        return $this->get('/api/v1/realtime/stream?once=1&device_id='.($device??$this->device)->id.'&after='.$after);
    }

    public function test_short_scoped_stream_excludes_other_devices_and_tracks_server_only_changes(): void
    {
        $other=Device::factory()->create();
        foreach([$this->device,$other] as $device)DB::table('realtime_updates')->insert(['device_id'=>$device->id,
            'owner_id'=>$device->current_owner_id,'kind'=>'test','payload'=>json_encode(['marker'=>$device->id]),'created_at'=>now()]);
        $first=$this->signal()->assertOk()->streamedContent();
        self::assertStringContainsString($this->device->id,$first); self::assertStringNotContainsString($other->id,$first);
        $revision=function(string $text){preg_match('/event: dashboard-state\ndata: (.+)/',$text,$match);return json_decode($match[1],true)['revision'];};
        self::assertSame($revision($first),$revision($this->signal()->assertOk()->streamedContent()));
        $id=(string) Str::uuid();
        DeviceCommand::create(['message_id'=>$id,'device_id'=>$this->device->id,'name'=>'device.ping','status'=>'queued','payload'=>[],
            'wire_payload'=>'{}','payload_hash'=>str_repeat('a',64),'issued_at'=>now(),'expires_at'=>now()->addMinute(),'actor_type'=>'system']);
        $queued=$revision($this->signal()->assertOk()->streamedContent());self::assertNotSame($revision($first),$queued);
        DB::table('device_commands')->where('message_id',$id)->update(['status'=>'expired']);
        self::assertNotSame($queued,$revision($this->signal()->assertOk()->streamedContent()));
        $this->signal(null,999)->assertOk();
        Queue::assertNothingPushed();
    }

    public function test_request_cache_respects_owner_device_scope_and_revocation_on_next_request(): void
    {
        DB::table('user_roles')->where('user_id',$this->user->id)->delete();
        $role=DB::table('roles')->where('name','viewer')->value('id');
        DB::table('user_roles')->insert(['user_id'=>$this->user->id,'role_id'=>$role,'owner_id'=>$this->device->current_owner_id]);
        $other=Device::factory()->create();
        $sameOwner=Device::factory()->create(['current_owner_id'=>$this->device->current_owner_id]);
        $this->signal()->assertOk();$this->signal($other)->assertNotFound();
        $this->user->devices()->attach($this->device->id);
        $this->signal($sameOwner)->assertNotFound();
        $this->getJson('/devices/'.$sameOwner->id.'?panels=1')->assertNotFound();
        $this->getJson('/devices/'.$this->device->id.'?section=live&panels=1')->assertOk();
        DB::table('user_roles')->where('user_id',$this->user->id)->delete();
        $this->signal()->assertForbidden();
        $this->getJson('/devices/'.$this->device->id.'?panels=1')->assertNotFound();
    }
}
