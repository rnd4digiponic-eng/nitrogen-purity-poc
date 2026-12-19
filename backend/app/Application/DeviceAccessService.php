<?php

namespace App\Application;

use App\Domain\Fleet\Device;
use App\Domain\Identity\User;

/**
 * Applies tenant scope for one concrete permission.
 *
 * A global role is deliberately not treated as a universal bypass. A user
 * can hold a global support role and an owner-admin role at the same time;
 * mixing those scopes must never turn an owner-only permission into global
 * access. Global access is therefore decided by the permission itself.
 */
final class DeviceAccessService
{
    public function isGlobal(User $user, string $permission): bool
    {
        return $user->hasGlobalPermission($permission);
    }

    public function allowsOwner(User $user, ?string $ownerId, string $permission): bool
    {
        if ($ownerId === null) {
            return false;
        }

        return $user->hasGlobalPermission($permission) || $user->hasPermission($permission, $ownerId);
    }

    /** @return list<string> */
    public function ownerIds(User $user, string $permission): array
    {
        return $user->hasGlobalPermission($permission) ? [] : $user->permittedOwnerIds($permission);
    }

    public function allows(User $user, Device $device, string $permission): bool
    {
        if ($user->hasGlobalPermission($permission)) {
            return true;
        }
        if (! $this->allowsOwner($user, $device->current_owner_id, $permission)) {
            return false;
        }

        if ($snapshot = \App\Support\DashboardAccessSnapshot::for($user)) {
            $ids = $snapshot->devices();
            return $ids === [] || in_array($device->id, $ids, true);
        }
        $hasExplicitDeviceScope = $user->devices()->exists();

        return ! $hasExplicitDeviceScope || $user->devices()->whereKey($device->id)->exists();
    }

    public function constrainDevices($query, User $user, string $permission = 'devices.view')
    {
        if (! $user->hasGlobalPermission($permission)) {
            $query->whereIn('current_owner_id', $user->permittedOwnerIds($permission));
            if ($user->devices()->exists()) {
                $query->whereIn('id', $user->devices()->pluck('devices.id'));
            }
        }

        return $query;
    }
}
