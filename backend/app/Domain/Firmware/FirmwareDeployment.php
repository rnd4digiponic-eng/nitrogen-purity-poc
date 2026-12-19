<?php
namespace App\Domain\Firmware;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
class FirmwareDeployment extends Model {use HasUuids;public function device(){return $this->belongsTo(\App\Domain\Fleet\Device::class);} public function command(){return $this->belongsTo(\App\Domain\Messaging\DeviceCommand::class,'command_id','message_id');} public function initiator(){return $this->belongsTo(\App\Domain\Identity\User::class,'initiated_by');} protected$fillable=['firmware_id','device_id','command_id','from_version','target_version','status','progress','error_code','error_message','initiated_by','release_environment'];}
