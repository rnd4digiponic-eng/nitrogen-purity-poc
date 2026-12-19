<?php

namespace Tests\Feature;

use App\Domain\Firmware\FirmwareFile;
use App\Domain\Firmware\FirmwareDeployment;
use App\Domain\Fleet\Device;
use App\Domain\Identity\User;
use App\Domain\Messaging\DeviceCommand;
use App\Support\FirmwarePresentation;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use Tests\TestCase;

class FirmwareWorkbenchTest extends TestCase
{
    use RefreshDatabase;
    private User $user;

    protected function setUp(): void
    {
        parent::setUp(); $this->seed(); $this->withoutVite(); Queue::fake(); Storage::fake('local'); URL::forceScheme('https');
        $this->user=User::create(['name'=>'Firmware manager','email'=>'firmware@example.test','password'=>'test-password','status'=>'active','must_change_password'=>false]);
        DB::table('user_roles')->insert(['user_id'=>$this->user->id,'role_id'=>DB::table('roles')->where('name','superadmin')->value('id')]);
        $this->actingAs($this->user);
    }

    private function file(string $environment='staging', string $status='released'): FirmwareFile
    {
        return FirmwareFile::create(['project'=>'nitropurity','version'=>'1.0.0','environment'=>$environment,'filename'=>'test.bin','storage_disk'=>'local','storage_path'=>'private/firmware/'.Str::uuid().'/test.bin','size_bytes'=>100,'sha256'=>hash('sha256','example'),'status'=>$status,'release_notes'=>'Test release','uploaded_by'=>$this->user->id]);
    }

    private function device(): Device
    {
        $device=Device::factory()->create(['firmware_version'=>'0.9.0']);
        $device->state()->create(['boot_id'=>(string)Str::uuid(),'online_status'=>'online','fsm'=>'idle']);
        return $device;
    }

    private function deploy(Device $device, FirmwareFile $file)
    {
        return $this->withHeader('Idempotency-Key',(string)Str::uuid())->postJson('/api/v1/devices/'.$device->id.'/firmware-deployments',['firmware_id'=>$file->id,'allow_downgrade'=>false]);
    }

    private function upload(string $environment, string $suffix='A')
    {
        $bytes="\xe9\x00\x00\x00NITROPURITY_IMAGE|nitropurity|1.0.0".$suffix;
        $manifest=['project'=>'nitropurity','environment'=>'nitropurity_esp32','version'=>'1.0.0','size_bytes'=>strlen($bytes),'flash_size_bytes'=>0x400000,'ota_slot_size_bytes'=>1900544,'sha256'=>hash('sha256',$bytes)];
        return $this->post('/api/v1/firmware',['environment'=>$environment,'release_notes'=>'Test upload','bin'=>UploadedFile::fake()->createWithContent('firmware.bin',$bytes),'manifest'=>UploadedFile::fake()->createWithContent('firmware.json',json_encode($manifest))],['Accept'=>'application/json']);
    }

    public function test_upload_keeps_existing_composite_identity_rules(): void
    {
        $this->upload('staging')->assertCreated();
        $this->upload('production')->assertCreated();
        $this->upload('staging','B')->assertCreated();
        $this->upload('staging')->assertConflict();
        $this->upload('local')->assertUnprocessable();
        self::assertSame(3,FirmwareFile::count());
        $audit = json_decode(DB::table('audit_logs')->where('action', 'post:api/v1/firmware')->first()->after, true);
        self::assertSame('staging', $audit['request']['environment']);
        self::assertArrayNotHasKey('bin', $audit['request']);
        self::assertArrayNotHasKey('manifest', $audit['request']);
    }

    public function test_promotion_preserves_artifact_and_deployment_environment(): void
    {
        $file=$this->file();$device=$this->device();
        $id=$this->deploy($device,$file)->assertAccepted()->json('data.id');
        $before=$file->only(['id','sha256','storage_path','filename','version']);
        $this->postJson('/api/v1/firmware/'.$file->id.'/promote',['reason'=>'Pengujian selesai'])->assertOk()->assertJsonPath('data.environment','production');
        self::assertSame($before,$file->fresh()->only(array_keys($before)));
        self::assertSame('staging',FirmwareDeployment::findOrFail($id)->release_environment);
        $audit=DB::table('audit_logs')->where('action','firmware.promoted')->first();
        self::assertSame('staging',json_decode($audit->before,true)['environment']);
        self::assertSame('Pengujian selesai',json_decode($audit->after,true)['reason']);
        $this->getJson('/api/v1/firmware-deployments/'.$id)->assertOk()->assertJsonPath('data.release_environment','staging')->assertJsonMissingPath('data.command.payload');
    }

    public function test_text_disguised_as_bin_is_rejected_without_persisting_upload(): void
    {
        $this->post('/api/v1/firmware', [
            'environment' => 'staging', 'release_notes' => 'Test',
            'bin' => UploadedFile::fake()->createWithContent('firmware.bin', 'not a binary image'),
            'manifest' => UploadedFile::fake()->createWithContent('firmware.json', '{}'),
        ], ['Accept' => 'application/json'])->assertUnprocessable();
        self::assertSame(0, FirmwareFile::count());
        self::assertSame([], Storage::disk('local')->allFiles());
    }

    public function test_deployment_retry_reuses_command_and_rejects_changed_payload(): void
    {
        $file = $this->file(); $device = $this->device();
        $url = '/api/v1/devices/'.$device->id.'/firmware-deployments';
        $payload = ['firmware_id' => $file->id, 'allow_downgrade' => false];
        $this->withHeader('Idempotency-Key', (string) Str::uuid());
        $id = $this->postJson($url, $payload)->assertAccepted()->json('data.id');
        $this->postJson($url, $payload)->assertAccepted()->assertJsonPath('data.id', $id);
        $payload['allow_downgrade'] = true;
        $this->postJson($url, $payload)->assertConflict();
        self::assertSame(1, DeviceCommand::count());
        self::assertSame(1, FirmwareDeployment::count());
        self::assertSame(1, DB::table('firmware_download_tokens')->count());
    }

    public function test_environment_migration_keeps_historical_deployment_without_inferred_environment(): void
    {
        $file = $this->file();
        $id = $this->deploy($this->device(), $file)->assertAccepted()->json('data.id');
        $migration = require database_path('migrations/2026_11_10_000001_capture_firmware_release_environment.php');
        $migration->down();
        self::assertFalse(\Illuminate\Support\Facades\Schema::hasColumn('firmware_deployments', 'release_environment'));
        $migration->up();
        self::assertNull(FirmwareDeployment::findOrFail($id)->release_environment);
        self::assertSame($file->id, FirmwareDeployment::findOrFail($id)->firmware_id);
    }

    public function test_promotion_collision_does_not_merge_records(): void
    {
        $file=$this->file();$this->file('production');
        $this->postJson('/api/v1/firmware/'.$file->id.'/promote',['reason'=>'Reviewed'])->assertConflict();
        self::assertSame('staging',$file->fresh()->environment);self::assertSame(2,FirmwareFile::count());
        self::assertSame(0,DB::table('audit_logs')->where('action','firmware.promoted')->count());
    }

    public function test_archive_waits_for_terminal_and_restored_used_draft_is_not_deleted(): void
    {
        $file=$this->file();$id=$this->deploy($this->device(),$file)->assertAccepted()->json('data.command_id');
        $this->patchJson('/api/v1/firmware/'.$file->id,['status'=>'archived'])->assertConflict();
        DeviceCommand::whereKey($id)->update(['status'=>'terminal_timeout']);
        $this->patchJson('/api/v1/firmware/'.$file->id,['status'=>'archived'])->assertConflict();
        DeviceCommand::whereKey($id)->update(['status'=>'failed']);
        $this->patchJson('/api/v1/firmware/'.$file->id,['status'=>'archived'])->assertOk();
        $this->patchJson('/api/v1/firmware/'.$file->id,['status'=>'released'])->assertConflict();
        $this->patchJson('/api/v1/firmware/'.$file->id,['status'=>'draft'])->assertUnprocessable();
        $this->patchJson('/api/v1/firmware/'.$file->id,['status'=>'draft','reason'=>'Periksa ulang'])->assertOk();
        $this->deleteJson('/api/v1/firmware/'.$file->id)->assertOk()->assertJsonPath('data.archived',true);
        self::assertNotNull($file->fresh());
    }

    public function test_review_requires_online_idle_and_reports_downgrade_without_command(): void
    {
        $file=$this->file();$device=$this->device();$device->update(['firmware_version'=>'2.0.0']);
        $url='/api/v1/devices/'.$device->id.'/firmware-deployments/review?firmware_id='.$file->id;
        $this->getJson($url)->assertOk()->assertJsonPath('data.downgrade',true);
        self::assertSame(0,DeviceCommand::count());
        $device->state()->update(['online_status'=>'offline']);$this->getJson($url)->assertConflict();
        $device->state()->update(['online_status'=>'online','fsm'=>'measuring']);$this->getJson($url)->assertConflict();
    }

    public function test_pages_and_detail_do_not_expose_storage_or_download_tokens(): void
    {
        $file=$this->file();$device=$this->device();$this->deploy($device,$file)->assertAccepted();
        $this->get('/firmware')->assertOk()->assertSee('Lingkungan rilis')->assertSee('Riwayat pembaruan');
        $this->get('/devices/'.$device->id.'?section=ota')->assertOk()->assertSee('Tinjau pembaruan')->assertSee('Versi terakhir dilaporkan');
        $this->getJson('/api/v1/firmware/'.$file->id)->assertOk()->assertJsonMissingPath('data.storage_path')->assertJsonPath('data.deployments_count',1);
    }

    public function test_view_permission_cannot_manage_or_deploy(): void
    {
        $file=$this->file();$device=$this->device();
        $viewer=User::create(['name'=>'Viewer','email'=>'fw-view@example.test','password'=>'test-password','status'=>'active','must_change_password'=>false]);
        $role=DB::table('roles')->insertGetId(['name'=>'firmware_reader','scope_type'=>'global','created_at'=>now(),'updated_at'=>now()]);
        DB::table('role_permissions')->insert(['role_id'=>$role,'permission_id'=>DB::table('permissions')->where('key','firmware.view')->value('id')]);
        DB::table('user_roles')->insert(['user_id'=>$viewer->id,'role_id'=>$role]);$this->actingAs($viewer);
        $this->get('/firmware')->assertOk()->assertDontSee('data-ota-upload',false);
        $this->postJson('/api/v1/firmware/'.$file->id.'/promote',['reason'=>'test'])->assertForbidden();
        $this->deploy($device,$file)->assertForbidden();
    }

    public function test_command_terminal_wins_over_stale_download_projection(): void
    {
        $file=$this->file();$id=$this->deploy($this->device(),$file)->assertAccepted()->json('data.id');
        $deployment=FirmwareDeployment::findOrFail($id);$deployment->update(['status'=>'downloaded','progress'=>100]);
        self::assertSame('downloaded',FirmwarePresentation::status($deployment));
        DeviceCommand::whereKey($deployment->command_id)->update(['status'=>'expired']);
        self::assertSame('expired',FirmwarePresentation::status($deployment->fresh('command')));
        $deployment->update(['release_environment'=>null]);
        $this->getJson('/api/v1/firmware-deployments/'.$id)->assertOk()->assertJsonPath('data.release_environment',null);
    }
}
