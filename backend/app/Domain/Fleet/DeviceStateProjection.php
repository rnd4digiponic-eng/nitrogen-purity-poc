<?php
namespace App\Domain\Fleet;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
class DeviceStateProjection extends Model { use HasUuids; protected $fillable=['device_id','boot_id','connection_seq','last_event_sequence','online_status','last_seen_at','fsm','solenoid_open','sensor','active_wifi_slot','rssi_dbm','config_revision','active_operation_id']; protected function casts():array{return ['sensor'=>'array','solenoid_open'=>'boolean','last_seen_at'=>'datetime'];} }
