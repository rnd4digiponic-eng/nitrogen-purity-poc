<?php
namespace App\Domain\Tenancy;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
class Owner extends Model { use HasUuids; protected $fillable=['code','name','status']; public function outlets(): HasMany{return $this->hasMany(Outlet::class);} }
