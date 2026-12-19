<?php

namespace App\Domain\Messaging;

use Illuminate\Database\Eloquent\Model;

class DeviceCommand extends Model
{
    protected $primaryKey = 'message_id';
    public $incrementing = false;
    protected $keyType = 'string';
    protected $dateFormat = 'Y-m-d H:i:s.u';
    protected $fillable = ['message_id','device_id','name','payload','wire_payload','payload_hash',
        'idempotency_key','status','issued_at','expires_at','published_at','accepted_at','terminal_at',
        'actor_type','actor_id','error_code','error_message'];
    // Payloads can contain Wi-Fi passwords and OTA download credentials.
    protected $hidden = ['payload','wire_payload','payload_hash'];
    protected function casts(): array
    {
        return ['payload'=>'encrypted:array','wire_payload'=>'encrypted','issued_at'=>'datetime',
            'expires_at'=>'datetime','published_at'=>'datetime','accepted_at'=>'datetime','terminal_at'=>'datetime'];
    }
    public function terminal(): bool
    {
        return in_array($this->status, ['completed','rejected','failed','expired','terminal_timeout'], true);
    }
    public function device() { return $this->belongsTo(\App\Domain\Fleet\Device::class); }
}
