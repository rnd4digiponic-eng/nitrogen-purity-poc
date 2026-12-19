<?php
namespace App\Console\Commands;
use App\Application\CreateDeviceCommandService;
use App\Domain\Fleet\Device;
use App\Domain\Scheduling\CronMatcher;
use App\Domain\Scheduling\Schedule;
use App\Domain\Scheduling\ScheduleRun;
use DateTimeImmutable;
use Illuminate\Console\Command;
final class DispatchDueSchedules extends Command {
 protected$signature='schedules:dispatch-due';protected$description='Membuat measurement command untuk schedule yang jatuh tempo.';
 public function handle(CreateDeviceCommandService$commands):int{Schedule::query()->where('enabled',true)->where('next_run_at','<=',now('UTC'))->orderBy('next_run_at')->limit(100)->pluck('id')->each(fn($id)=>$this->dispatchOne($id,$commands));return self::SUCCESS;}
 private function dispatchOne(string$id,CreateDeviceCommandService$commands):void{$schedule=Schedule::query()->find($id);if(!$schedule||!$schedule->enabled||!$schedule->next_run_at||$schedule->next_run_at->isFuture())return;$scheduledFor=$schedule->next_run_at->copy();$run=ScheduleRun::firstOrCreate(['schedule_id'=>$schedule->id,'scheduled_for'=>$scheduledFor],['status'=>'dispatching']);if(!$run->wasRecentlyCreated)return;try{$device=$schedule->device_id?Device::query()->find($schedule->device_id):Device::query()->where('current_outlet_id',$schedule->outlet_id)->where('status','active')->orderBy('id')->first();if(!$device)throw new \RuntimeException('SCHEDULE_DEVICE_NOT_FOUND');$data=array_merge($schedule->measurement_options??[],['trigger'=>'schedule']);$data['timeout_ms']=$data['timeout_ms']??120000;$data['emit_samples']=$data['emit_samples']??false;$key='schedule:'.$schedule->id.':'.$scheduledFor->getTimestamp();$command=$commands->create($device,'measurement.start',$data,'schedule',$schedule->id,120,$key);$run->update(['command_id'=>$command->message_id,'status'=>'created']);}catch(\Throwable$e){$run->update(['status'=>'failed']);report($e);}finally{$next=CronMatcher::nextUtc($schedule->cron_rule,$schedule->timezone,new DateTimeImmutable($scheduledFor->toIso8601String()));$schedule->update(['next_run_at'=>$next]);}}
}
