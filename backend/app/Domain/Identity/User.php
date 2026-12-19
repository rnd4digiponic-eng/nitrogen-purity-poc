<?php

namespace App\Domain\Identity;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

class User extends Authenticatable
{
    use HasUuids, Notifiable;
    protected $fillable = ['name', 'email', 'password', 'status', 'must_change_password'];
    protected $hidden = ['password', 'remember_token'];
    protected function casts(): array { return ['password' => 'hashed', 'must_change_password' => 'boolean']; }
    public function owners(): BelongsToMany { return $this->belongsToMany(\App\Domain\Tenancy\Owner::class, 'user_owner_scopes'); }
    public function devices(): BelongsToMany { return $this->belongsToMany(\App\Domain\Fleet\Device::class, 'user_device_scopes'); }
    private function permissionQuery(string $key)
    {
        return \DB::table('user_roles')->join('roles','roles.id','=','user_roles.role_id')
            ->join('role_permissions','role_permissions.role_id','=','roles.id')
            ->join('permissions','permissions.id','=','role_permissions.permission_id')
            ->where('user_roles.user_id',$this->id)->where('permissions.key',$key);
    }
    public function hasGlobalPermission(string $key): bool
    {
        if ($this->status !== 'active') return false;
        if ($snapshot = \App\Support\DashboardAccessSnapshot::for($this)) return $snapshot->global($key);
        return $this->status==='active'&&$this->permissionQuery($key)->where('roles.scope_type','global')
            ->whereNull('user_roles.owner_id')->exists();
    }
    public function hasPermission(string $key,?string $ownerId=null): bool
    {
        if($this->status!=='active')return false;
        if ($snapshot = \App\Support\DashboardAccessSnapshot::for($this)) return $snapshot->allows($key, $ownerId);
        if($this->hasGlobalPermission($key))return true;
        $query=$this->permissionQuery($key)->where('roles.scope_type','owner')
            ->whereIn('user_roles.owner_id',$this->owners()->pluck('owners.id'));
        if($ownerId!==null)$query->where('user_roles.owner_id',$ownerId);
        return $query->exists();
    }
    public function permittedOwnerIds(string $key): array
    {
        if($this->status!=='active')return [];
        if ($snapshot = \App\Support\DashboardAccessSnapshot::for($this)) return $snapshot->owners($key);
        return $this->permissionQuery($key)->where('roles.scope_type','owner')
            ->whereIn('user_roles.owner_id',$this->owners()->pluck('owners.id'))
            ->distinct()->pluck('user_roles.owner_id')->all();
    }
}
