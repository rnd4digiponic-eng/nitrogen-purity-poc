<?php
namespace Tests\Feature;
use App\Domain\Identity\ApiClient;
use App\Domain\Measurement\Measurement;
use App\Domain\Tenancy\Outlet;
use App\Domain\Tenancy\Owner;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;
class PosMeasurementTest extends TestCase {use RefreshDatabase;public function test_token_is_scoped_to_outlet_and_returns_only_stable_result():void{$owner=Owner::create(['code'=>'o1','name'=>'Owner','status'=>'active']);$outlet=Outlet::create(['owner_id'=>$owner->id,'code'=>'x','name'=>'Outlet','status'=>'active']);$raw='np_pos_'.str_repeat('a',43);$client=ApiClient::create(['type'=>'pos','name'=>'POS','token_prefix'=>substr($raw,0,19),'token_hash'=>hash('sha256',$raw),'status'=>'active']);$pid=DB::table('permissions')->insertGetId(['key'=>'pos.measurements.read','description'=>'read','created_at'=>now(),'updated_at'=>now()]);DB::table('api_client_permissions')->insert(['api_client_id'=>$client->id,'permission_id'=>$pid]);DB::table('api_client_outlet_scopes')->insert(['api_client_id'=>$client->id,'owner_id'=>$owner->id,'outlet_id'=>$outlet->id]);$deviceId=(string)Str::uuid();DB::table('devices')->insert(['id'=>$deviceId,'hardware_id'=>'a1b2c3d4e5f6','name'=>'D','current_owner_id'=>$owner->id,'current_outlet_id'=>$outlet->id,'status'=>'active','created_at'=>now(),'updated_at'=>now()]);Measurement::create(['id'=>(string)Str::uuid(),'device_id'=>$deviceId,'owner_id'=>$owner->id,'outlet_id'=>$outlet->id,'status'=>'completed','trigger'=>'remote','completed_at'=>now(),'quality'=>'stable','nitrogen_percent_calculated'=>99.95,'oxygen_calibrated_percent'=>0.05,'pressure_mbar'=>1013.2,'temperature_celsius'=>25,'sample_count'=>10]);$this->withToken($raw)->getJson("/api/v1/pos/outlets/{$outlet->id}/nitrogen-purity/latest")->assertOk()->assertJsonPath('data.quality','stable');}}
