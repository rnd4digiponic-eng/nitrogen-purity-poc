<?php
namespace App\Domain\Monitoring;
use Illuminate\Database\Eloquent\Model;
class DeviceAlarm extends Model { protected $primaryKey='alarm_id'; public $incrementing=false; protected $keyType='string'; protected $fillable=['alarm_id','device_id','code','severity','message','details','raised_at','cleared_at','latched']; protected function casts():array{return ['details'=>'array','raised_at'=>'datetime','cleared_at'=>'datetime','latched'=>'boolean'];} }
