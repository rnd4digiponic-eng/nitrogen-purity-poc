<?php
use Illuminate\Support\Facades\Broadcast;
Broadcast::channel('device.{deviceId}',fn($user,string$deviceId)=>$user->devices()->whereKey($deviceId)->exists()||$user->owners()->whereHas('outlets.devices',fn($q)=>$q->whereKey($deviceId))->exists());
