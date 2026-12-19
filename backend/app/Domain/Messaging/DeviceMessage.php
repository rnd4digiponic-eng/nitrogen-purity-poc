<?php
namespace App\Domain\Messaging;
use Illuminate\Database\Eloquent\Model;
class DeviceMessage extends Model { public $timestamps=false; protected $fillable=['device_id','message_id','topic_kind','message_stage','name','status','payload','payload_hash','occurred_at','received_at','boot_id','sequence','connection_seq']; protected function casts():array{return ['payload'=>'array','occurred_at'=>'datetime','received_at'=>'datetime'];} }
