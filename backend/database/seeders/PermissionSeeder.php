<?php
namespace Database\Seeders;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
class PermissionSeeder extends Seeder {public function run():void{$keys=['owners.manage','outlets.manage','users.manage_global','users.manage_owner','roles.manage','api_clients.manage','pos.measurements.read','devices.view','devices.view_live','devices.control','devices.assign','devices.restart','devices.stream','measurements.view','measurements.start','measurements.cancel','measurements.export','config.view','config.update','safety.configure','wifi.view_secret','wifi.update','calibration.auto','calibration.manual','faults.reset','firmware.view','firmware.manage','firmware.download','firmware.deploy','schedules.view','schedules.manage','alarms.view','audit.view'];foreach($keys as$key)DB::table('permissions')->updateOrInsert(['key'=>$key],['description'=>str_replace(['.','_'],' ',$key),'menu_key'=>strtok($key,'.'),'created_at'=>now(),'updated_at'=>now()]);}}
