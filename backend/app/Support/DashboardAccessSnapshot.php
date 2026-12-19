<?php

namespace App\Support;

use App\Domain\Identity\User;
use Illuminate\Support\Facades\DB;

/** Read-only dashboard authorization snapshot, owned by one HTTP request only. */
final class DashboardAccessSnapshot
{
    private array $global = [];
    private array $owners = [];
    private ?array $devices = null;

    private function __construct(private readonly User $user)
    {
        $memberships = $user->owners()->pluck('owners.id')->all();
        $grants = DB::table('user_roles')->join('roles', 'roles.id', '=', 'user_roles.role_id')
            ->join('role_permissions', 'role_permissions.role_id', '=', 'roles.id')
            ->join('permissions', 'permissions.id', '=', 'role_permissions.permission_id')
            ->where('user_roles.user_id', $user->id)
            ->get(['permissions.key', 'roles.scope_type', 'user_roles.owner_id']);
        foreach ($grants as $grant) {
            if ($grant->scope_type === 'global' && $grant->owner_id === null) {
                $this->global[$grant->key] = true;
            } elseif ($grant->scope_type === 'owner' && in_array($grant->owner_id, $memberships, true)) {
                $this->owners[$grant->key][$grant->owner_id] = true;
            }
        }
    }

    public static function for(User $user): ?self
    {
        // Opt in only in read controllers. Mutation/worker permission checks stay live.
        if (! app()->bound('request')) return null;
        $request = request();
        if (! $request->attributes->get('dashboard_access_snapshot')) return null;
        $key = 'dashboard_access_snapshot.'.$user->id;
        if (! $request->attributes->has($key)) $request->attributes->set($key, new self($user));
        return $request->attributes->get($key);
    }

    public function global(string $permission): bool { return isset($this->global[$permission]); }

    public function allows(string $permission, ?string $owner): bool
    {
        return $this->global($permission) || ($owner === null
            ? ! empty($this->owners[$permission]) : isset($this->owners[$permission][$owner]));
    }

    public function owners(string $permission): array { return array_keys($this->owners[$permission] ?? []); }

    public function devices(): array
    {
        return $this->devices ??= $this->user->devices()->pluck('devices.id')->all();
    }

    public function revision(): string
    {
        return hash('sha256', serialize([$this->global, $this->owners, $this->devices()]));
    }
}
