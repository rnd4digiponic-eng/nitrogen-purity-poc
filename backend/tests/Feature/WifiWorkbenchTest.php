<?php

namespace Tests\Feature;

use App\Domain\Fleet\Device;
use App\Domain\Identity\User;
use App\Domain\Messaging\DeviceMessage;
use App\Domain\Tenancy\Owner;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestCase;

class WifiWorkbenchTest extends TestCase
{
    use RefreshDatabase;

    private Device $device;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite(); $this->seed(); Queue::fake();
        $owner = Owner::create(['code'=>'wifi-test', 'name'=>'Wi-Fi test', 'status'=>'active']);
        $this->device = Device::factory()->create(['current_owner_id'=>$owner->id]);
        $this->device->state()->create(['online_status'=>'offline', 'fsm'=>'idle']);
        $user = User::create(['name'=>'Wi-Fi user', 'email'=>'wifi@example.test', 'password'=>'test-only-password', 'status'=>'active', 'must_change_password'=>false]);
        $user->owners()->attach($owner->id);
        DB::table('user_roles')->insert(['user_id'=>$user->id, 'role_id'=>DB::table('roles')->where('name','owner_admin')->value('id'), 'owner_id'=>$owner->id]);
        $this->actingAs($user);
        foreach (['primary', 'backup', 'factory'] as $slot) {
            DB::table('device_wifi_profiles')->insert(['device_id'=>$this->device->id, 'slot'=>$slot, 'enabled'=>$slot!=='primary',
                'ssid'=>Crypt::encryptString('Test '.$slot), 'password'=>Crypt::encryptString('test-only-'.$slot),
                'revision'=>9, 'verified_at'=>now()]);
        }
    }

    private function endpoint(): string { return '/api/v1/devices/'.$this->device->id.'/wifi'; }

    private function reading(string $name, int $revision, string $slot, string $time, string $status = 'completed'): void
    {
        DeviceMessage::create(['device_id'=>$this->device->id, 'message_id'=>(string) Str::uuid(), 'topic_kind'=>'response',
            'message_stage'=>'terminal', 'name'=>$name, 'status'=>$status, 'payload'=>['data'=>['wifi_revision'=>$revision,'active_slot'=>$slot]],
            'payload_hash'=>str_repeat('a',64), 'received_at'=>$time]);
    }

    public function test_offline_read_uses_saved_response_metadata_without_revealing_or_sending(): void
    {
        $this->reading('wifi.config.read',9,'backup','2026-10-26 07:00:00');
        $this->reading('wifi.config.update',10,'primary','2026-10-26 07:05:00');
        $this->reading('wifi.config.read',11,'factory','2026-10-26 07:06:00','failed');
        $response=$this->getJson($this->endpoint())->assertOk()->assertJsonCount(3,'data')
            ->assertJsonPath('meta.wifi_revision',10)->assertJsonPath('meta.active_slot','primary')
            ->assertJsonPath('meta.last_read_at','2026-10-26T07:00:00.000000Z')
            ->assertJsonPath('meta.active_slot_observed_at','2026-10-26T07:05:00.000000Z');
        foreach ($response->json('data') as $profile) self::assertSame('********',$profile['password']);
        $this->assertDatabaseCount('wifi_secret_access_audits',0);
        $this->assertDatabaseCount('device_commands',0);
    }

    public function test_missing_reading_time_is_not_invented_from_verified_at(): void
    {
        $this->getJson($this->endpoint())->assertOk()->assertJsonPath('meta.last_read_at',null)
            ->assertJsonPath('meta.active_slot',null)->assertJsonPath('meta.wifi_revision',9);
    }

    public function test_each_eye_only_returns_selected_secret_and_automatically_audits_purpose(): void
    {
        foreach (['primary','backup','factory'] as $slot) {
            $response=$this->getJson($this->endpoint().'?include_passwords=1&slot='.$slot)->assertOk()
                ->assertJsonCount(1,'data')->assertJsonPath('data.0.slot',$slot)->assertJsonPath('data.0.password','test-only-'.$slot);
            self::assertStringContainsString('no-store',$response->headers->get('Cache-Control'));
            foreach (array_diff(['primary','backup','factory'],[$slot]) as $other) $response->assertDontSee('test-only-'.$other);
            $this->assertDatabaseHas('wifi_secret_access_audits',['device_id'=>$this->device->id,'purpose'=>'Menampilkan password profil '.ucfirst($slot).' melalui dashboard.']);
        }
        $this->assertDatabaseCount('wifi_secret_access_audits',3);
        $this->assertDatabaseCount('device_commands',0);
    }

    public function test_invalid_slot_and_legacy_unaudited_reveal_are_rejected(): void
    {
        $this->getJson($this->endpoint().'?include_passwords=1&slot=invalid')->assertUnprocessable();
        $this->getJson($this->endpoint().'?include_passwords=1')->assertUnprocessable();
        $this->assertDatabaseCount('wifi_secret_access_audits',0);
    }

    public function test_other_owner_cannot_reveal_a_profile(): void
    {
        $other = Owner::create(['code'=>'other-wifi', 'name'=>'Other owner', 'status'=>'active']);
        $device = Device::factory()->create(['current_owner_id'=>$other->id]);
        $this->getJson('/api/v1/devices/'.$device->id.'/wifi?include_passwords=1&slot=backup')->assertForbidden();
        $this->assertDatabaseCount('wifi_secret_access_audits',0);
    }
}
