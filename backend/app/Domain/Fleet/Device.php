<?php
namespace App\Domain\Fleet;
use Database\Factories\DeviceFactory;
use Illuminate\Database\Eloquent\Attributes\UseFactory;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\Factories\HasFactory;
#[UseFactory(DeviceFactory::class)]
class Device extends Model { use HasFactory, HasUuids; protected $fillable=['hardware_id','name','current_owner_id','current_outlet_id','status','firmware_version']; public function owner():BelongsTo{return $this->belongsTo(\App\Domain\Tenancy\Owner::class,'current_owner_id');} public function outlet():BelongsTo{return $this->belongsTo(\App\Domain\Tenancy\Outlet::class,'current_outlet_id');} public function state():HasOne{return $this->hasOne(DeviceStateProjection::class);} }
