<?php
namespace App\Domain\Scheduling;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
class Schedule extends Model {use HasUuids;protected$fillable=['owner_id','outlet_id','device_id','cron_rule','timezone','measurement_options','enabled','next_run_at'];protected function casts():array{return['measurement_options'=>'array','enabled'=>'boolean','next_run_at'=>'datetime'];}}
