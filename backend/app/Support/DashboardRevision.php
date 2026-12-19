<?php

namespace App\Support;

use App\Domain\Fleet\Device;
use Illuminate\Support\Facades\DB;

final class DashboardRevision
{
    /** Detect server-side changes too: queued/expired commands need not emit MQTT events. */
    public static function forDevice(Device $device): string
    {
        $state = DB::table('device_state_projections')->where('device_id', $device->id)->first();
        $config = DB::table('device_configs')->where('device_id', $device->id)->first(['revision', 'hash', 'synced_at']);
        $commands = DB::table('device_commands')->where('device_id', $device->id)
            ->select(['message_id','name','status','published_at','accepted_at','terminal_at','error_code'])
            ->orderByDesc('created_at')->orderByDesc('message_id')->limit(20)->get();
        $active = $state?->active_operation_id ? DB::table('device_commands')->where('device_id', $device->id)
            ->where('message_id', $state->active_operation_id)->first(['message_id','status','error_code']) : null;
        return hash('sha256', json_encode([$device->only(['status','name','current_owner_id','current_outlet_id']),
            $state, $config, $commands, $active], JSON_THROW_ON_ERROR));
    }
}
