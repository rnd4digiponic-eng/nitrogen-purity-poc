<?php
namespace App\Domain\Identity;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
class ApiClient extends Model { use HasUuids; protected $fillable=['type','name','token_prefix','token_hash','status','expires_at','last_used_at','created_by']; protected $hidden=['token_hash']; protected function casts():array{return ['expires_at'=>'datetime','last_used_at'=>'datetime'];} public function outlets():BelongsToMany{return $this->belongsToMany(\App\Domain\Tenancy\Outlet::class,'api_client_outlet_scopes')->withPivot('owner_id');} public function active():bool{return $this->status==='active'&&($this->expires_at===null||$this->expires_at->isFuture());} }
