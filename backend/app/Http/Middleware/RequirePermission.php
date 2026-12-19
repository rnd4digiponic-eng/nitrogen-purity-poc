<?php
namespace App\Http\Middleware;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;
class RequirePermission {
 public function handle(Request $request,Closure $next,string $permission):Response {
  $user=$request->user();abort_unless($user&&$user->status==='active',401,'UNAUTHENTICATED');
  $device=$request->route('device');$owner=$request->route('owner');$schedule=$request->route('schedule');
  $ownerId=$device instanceof \App\Domain\Fleet\Device?$device->current_owner_id:
      ($owner instanceof \App\Domain\Tenancy\Owner?$owner->id:
      ($schedule instanceof \App\Domain\Scheduling\Schedule?$schedule->owner_id:null));
  $globalOnly=in_array($permission,['owners.manage','roles.manage','users.manage_global','firmware.manage'],true);
  abort_unless($globalOnly?$user->hasGlobalPermission($permission):$user->hasPermission($permission,$ownerId),403,'API_PERMISSION_DENIED');
  if($device instanceof \App\Domain\Fleet\Device)abort_unless(app(\App\Application\DeviceAccessService::class)->allows($user,$device,$permission),404);
  return $next($request);
 }
}
