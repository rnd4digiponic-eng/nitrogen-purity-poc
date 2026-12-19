<?php
namespace App\Http\Controllers\Api;
use App\Application\CommandDataValidator;
use App\Application\DeviceAccessService;
use App\Domain\Fleet\Device;
use App\Domain\Scheduling\Schedule;
use App\Domain\Scheduling\ScheduleRun;
use App\Domain\Scheduling\CronMatcher;
use App\Domain\Tenancy\Outlet;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
final class ScheduleController extends Controller {
 public function index(Request$r,DeviceAccessService$access):JsonResponse{$q=Schedule::query()->orderBy('next_run_at');if(!$access->isGlobal($r->user(),'schedules.view'))$q->whereIn('owner_id',$access->ownerIds($r->user(),'schedules.view'));return response()->json(['data'=>$q->paginate(50)]);}
 public function store(Request$r,DeviceAccessService$access,CommandDataValidator$commands):JsonResponse{$v=$this->validated($r);$this->authorizeTargets($r,$v,$access);CronMatcher::validate($v['cron_rule']);$v['measurement_options']=$this->measurementOptions($v['measurement_options'],$commands);$v['next_run_at']=($v['enabled']??true)?CronMatcher::nextUtc($v['cron_rule'],$v['timezone'],new \DateTimeImmutable('now',new \DateTimeZone('UTC'))):null;return response()->json(['data'=>Schedule::create($v)],201);}
 public function update(Request$r,Schedule$schedule,DeviceAccessService$access,CommandDataValidator$commands):JsonResponse{abort_unless($access->allowsOwner($r->user(),$schedule->owner_id,'schedules.manage'),404);$v=$this->validated($r,true);$merged=array_merge($schedule->only(['owner_id','outlet_id','device_id','cron_rule','timezone','enabled','measurement_options']),$v);$this->authorizeTargets($r,$merged,$access);CronMatcher::validate($merged['cron_rule']);if(isset($v['measurement_options']))$v['measurement_options']=$this->measurementOptions($v['measurement_options'],$commands);$v['next_run_at']=$merged['enabled']?CronMatcher::nextUtc($merged['cron_rule'],$merged['timezone'],new \DateTimeImmutable('now',new \DateTimeZone('UTC'))):null;$schedule->update($v);return response()->json(['data'=>$schedule->fresh()]);}
 public function destroy(Request$r,Schedule$schedule,DeviceAccessService$access):JsonResponse{abort_unless($access->allowsOwner($r->user(),$schedule->owner_id,'schedules.manage'),404);$schedule->delete();return response()->json(['data'=>['deleted'=>true]]);}
 public function runs(Request$r,DeviceAccessService$access):JsonResponse{$q=ScheduleRun::query()->join('schedules','schedules.id','=','schedule_runs.schedule_id')->select('schedule_runs.*')->orderByDesc('scheduled_for');if(!$access->isGlobal($r->user(),'schedules.view'))$q->whereIn('schedules.owner_id',$access->ownerIds($r->user(),'schedules.view'));return response()->json(['data'=>$q->paginate(50)]);}
 private function validated(Request$r,bool$partial=false):array{$prefix=$partial?'sometimes':'required';return$r->validate(['owner_id'=>[$prefix,'uuid','exists:owners,id'],'outlet_id'=>['nullable','uuid','exists:outlets,id'],'device_id'=>['nullable','uuid','exists:devices,id'],'cron_rule'=>[$prefix,'string','max:64','regex:/^\S+\s+\S+\s+\S+\s+\S+\s+\S+$/'],'timezone'=>[$prefix,'timezone:all'],'measurement_options'=>[$prefix,'array'],'enabled'=>['sometimes','boolean']]);}
 private function authorizeTargets(Request$r,array$v,DeviceAccessService$access):void{abort_unless($access->allowsOwner($r->user(),$v['owner_id']??null,'schedules.manage'),404);abort_if(empty($v['outlet_id'])&&empty($v['device_id']),422,'SCHEDULE_TARGET_REQUIRED');if(!empty($v['outlet_id']))abort_unless(Outlet::query()->whereKey($v['outlet_id'])->where('owner_id',$v['owner_id'])->exists(),422);if(!empty($v['device_id']))abort_unless(Device::query()->whereKey($v['device_id'])->where('current_owner_id',$v['owner_id'])->exists(),422);}
 private function measurementOptions(array$options,CommandDataValidator$commands):array{$data=array_merge(['trigger'=>'schedule','timeout_ms'=>120000,'emit_samples'=>false],$options);$data['trigger']='schedule';return$commands->validate('measurement.start',$data);}
}
