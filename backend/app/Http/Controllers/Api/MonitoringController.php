<?php

namespace App\Http\Controllers\Api;

use App\Application\DeviceAccessService;
use App\Domain\Monitoring\QueueHealth;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

final class MonitoringController extends Controller
{
    public function alarms(Request $request, DeviceAccessService $access): JsonResponse
    {
        $query = DB::table('device_alarms')->join('devices', 'devices.id', '=', 'device_alarms.device_id')
            ->select('device_alarms.*', 'devices.name as device_name', 'devices.hardware_id')
            ->orderByRaw('device_alarms.cleared_at IS NULL DESC')->orderByDesc('device_alarms.raised_at');
        $this->scopeDevices($query, $request, $access, 'devices.id');

        return response()->json(['data' => $query->paginate(100)]);
    }

    public function audit(Request $request, DeviceAccessService $access): JsonResponse
    {
        $query = DB::table('audit_logs')->orderByDesc('id');
        if (! $access->isGlobal($request->user(), 'audit.view')) {
            $query->whereIn('owner_id', $access->ownerIds($request->user(), 'audit.view'));
            if ($request->user()->devices()->exists()) {
                $query->whereIn('device_id', $request->user()->devices()->pluck('devices.id'));
            }
        }

        return response()->json(['data' => $query->paginate(100)]);
    }

    public function health(QueueHealth $queueHealth): JsonResponse
    {
        $mqtt = Cache::get('health:mqtt-worker', ['connected' => false, 'last_loop_at' => null]);

        return response()->json(['data' => [
            'web' => 'ready',
            'mqtt_worker' => $mqtt,
            'scheduler' => app(\App\Domain\Monitoring\SchedulerHealth::class)->snapshot(),
            'queue_depth' => $queueHealth->snapshot()['queue_depth'],
            'failed_jobs' => DB::table('failed_jobs')->count(),
            'quarantine_last_hour' => DB::table('mqtt_quarantine_messages')->where('received_at', '>=', now('UTC')->subHour())->count(),
            'devices_online' => DB::table('device_state_projections')->where('online_status', 'online')->count(),
            'commands_waiting_terminal' => DB::table('device_commands')->where('status', 'accepted')->count(),
            'server_time' => now('UTC')->toISOString(),
        ]]);
    }

    private function scopeDevices($query, Request $request, DeviceAccessService $access, string $column): void
    {
        if ($access->isGlobal($request->user(), 'alarms.view')) {
            return;
        }
        $devices = \App\Domain\Fleet\Device::query()->select('id');
        $access->constrainDevices($devices, $request->user(), 'alarms.view');
        $query->whereIn($column, $devices);
    }
}
