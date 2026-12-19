<?php

namespace App\Http\Controllers\Api;

use App\Application\DeviceAccessService;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class RealtimeController extends Controller
{
    public function stream(Request $request, DeviceAccessService $access): StreamedResponse
    {
        $request->validate(['device_id' => ['sometimes','uuid'], 'after' => ['sometimes','integer','min:0'], 'once' => ['sometimes','boolean']]);
        $lastId = max(0, (int) ($request->header('Last-Event-ID') ?: $request->query('after', 0)));
        $user = $request->user();
        $device = $request->filled('device_id') ? \App\Domain\Fleet\Device::findOrFail($request->query('device_id')) : null;
        if ($device) abort_unless($access->allows($user, $device, 'devices.view'), 404);
        // Short connections avoid occupying the local development web worker
        // while a button request is waiting. EventSource resumes via its cursor.
        $once = $request->boolean('once');

        // Capture before reading updates. A concurrent change is detected on the next read.
        $revision = $once && $device ? hash('sha256', \App\Support\DashboardRevision::forDevice($device)
            .\App\Support\DashboardAccessSnapshot::for($user)?->revision()) : null;
        return response()->stream(function () use ($access, $user, $lastId, $once, $device, $revision): void {
            $cursor = $lastId;
            $deadline = microtime(true) + 25;
            echo "retry: 3000\n\n";
            @ob_flush();
            flush();
            while (microtime(true) < $deadline && ! connection_aborted()) {
                $query = DB::table('realtime_updates')->where('id', '>', $cursor)->orderBy('id')->limit(100);
                if ($device) $query->where('device_id', $device->id);
                if (! $access->isGlobal($user, 'devices.view')) {
                    $query->whereIn('owner_id', $access->ownerIds($user, 'devices.view'));
                    $ids = \App\Support\DashboardAccessSnapshot::for($user)?->devices() ?? $user->devices()->pluck('devices.id')->all();
                    if ($ids !== []) $query->whereIn('device_id', $ids);
                }
                $rows = $query->get();
                foreach ($rows as $row) {
                    $cursor = (int) $row->id;
                    $payload = json_decode($row->payload, true, 64, JSON_THROW_ON_ERROR);
                    $payload['_realtime'] = ['device_id' => $row->device_id, 'kind' => $row->kind, 'created_at' => $row->created_at];
                    echo 'id: '.$cursor."\n";
                    echo "event: device-update\n";
                    echo 'data: '.json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)."\n\n";
                }
                if ($rows->isEmpty()) {
                    echo ": keepalive\n\n";
                }
                if ($revision !== null) echo "event: dashboard-state\ndata: ".json_encode(['revision'=>$revision], JSON_THROW_ON_ERROR)."\n\n";
                @ob_flush();
                flush();
                if ($once) break;
                usleep(500_000);
            }
        }, 200, [
            'Content-Type' => 'text/event-stream',
            'Cache-Control' => 'no-cache, no-store, must-revalidate',
            'X-Accel-Buffering' => 'no',
            'Connection' => 'keep-alive',
        ]);
    }
}
