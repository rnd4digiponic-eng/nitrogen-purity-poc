<?php
namespace App\Domain\Scheduling;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
class ScheduleRun extends Model {use HasUuids;protected$fillable=['schedule_id','scheduled_for','command_id','status'];protected function casts():array{return['scheduled_for'=>'datetime'];}}
