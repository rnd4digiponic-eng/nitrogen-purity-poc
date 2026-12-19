<?php
namespace App\Domain\Tenancy;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
class Outlet extends Model { use HasUuids; protected $fillable=['owner_id','code','name','address','timezone','status']; public function owner():BelongsTo{return $this->belongsTo(Owner::class);} public function devices():HasMany{return $this->hasMany(\App\Domain\Fleet\Device::class,'current_outlet_id');} }
