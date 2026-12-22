<?php

namespace App\Http\Controllers;

use App\Application\DeviceAccessService;
use App\Domain\Firmware\FirmwareDeployment;
use App\Domain\Firmware\FirmwareFile;
use App\Domain\Fleet\Device;
use App\Domain\Identity\ApiClient;
use App\Domain\Identity\User;
use App\Domain\Measurement\Measurement;
use App\Domain\Monitoring\QueueHealth;
use App\Domain\Scheduling\Schedule;
use App\Domain\Tenancy\Owner;
use App\Support\AlarmAuditLookup;
use App\Support\CommandAuditLookup;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class DashboardController extends Controller
{
    public function index(Request $request, DeviceAccessService $access)
    {
        abort_unless($request->user()->hasPermission('devices.view'), 403);
        $query = Device::query()->with(['owner', 'outlet', 'state'])->orderBy('name');
        $access->constrainDevices($query, $request->user());
        $devices = $query->paginate(30);
        $visibleIds = $this->visibleDeviceIds($request, $access);
        $dayStart = \Carbon\CarbonImmutable::now(\App\Support\DashboardTime::TIMEZONE)->startOfDay();
        $stats = [
            'total' => count($visibleIds),
            'online' => DB::table('device_state_projections')->whereIn('device_id', $visibleIds)->where('online_status', 'online')->count(),
            'active_alarms' => DB::table('device_alarms')->whereIn('device_id', $visibleIds)->whereNull('cleared_at')->count(),
            'measurements_today' => Measurement::query()->whereIn('device_id', $visibleIds)->where('completed_at', '>=', $dayStart->utc())->where('completed_at', '<', $dayStart->addDay()->utc())->stable()->count(),
        ];

        $registrationOwners = $request->user()->hasGlobalPermission('devices.assign')
            ? Owner::query()->with('outlets')->orderBy('name')->get() : collect();

        $valves = app(\App\Application\DeviceDashboardReadings::class)->valvesForDevices($devices->getCollection());

        return view('devices.index', compact('devices', 'stats', 'registrationOwners', 'valves'));
    }

    public function device(Request $request, Device $device, DeviceAccessService $access)
    {
        $request->attributes->set('dashboard_access_snapshot', true);
        abort_unless($access->allows($request->user(), $device, 'devices.view'), 404);
        // Capture before reads: a concurrent event must remain visible to the next check.
        $cursor = (int) DB::table('realtime_updates')->where('device_id', $device->id)->max('id');
        $device->load(['owner', 'outlet', 'state']);
        if ($request->has('activity_detail')) {
            $request->validate(['activity_detail' => ['required', 'uuid'], 'activity_kind' => ['required', 'in:command,alarm']]);
            $detail = app(\App\Support\ActivityHistory::class)->detail($device, $request->query('activity_kind'), $request->query('activity_detail'));
            $detail['change'] = $detail['kind'] === 'command'
                ? app(\App\Support\CommandChangePresentation::class)->forCommand($detail['entry'], $device, $request->user()) : null;
            return response()->json(['id' => $request->query('activity_detail'), 'kind' => $detail['kind'],
                'html' => view('devices.activity-detail', $detail + ['device' => $device])->render(),
            ])->header('Cache-Control', 'private, no-store');
        }
        if ($request->has('measurement_detail')) {
            $request->validate(['measurement_detail' => ['required', 'uuid']]);
            $measurement = Measurement::query()->where('device_id', $device->id)->whereKey($request->query('measurement_detail'))->firstOrFail();
            $measurementDetails = app(\App\Support\MeasurementPresentation::class)->details($device, $measurement);
            return response()->json(['id' => $measurement->id, 'html' => view('devices.panels.measurement-fields', [
                'm' => $measurement, 'measurementDetails' => $measurementDetails, 'detailContext' => 'dialog',
            ])->render()])->header('Cache-Control', 'private, no-store');
        }
        $sections = ['live' => 'Pemantauan', 'measurement' => 'Pengukuran', 'history' => 'Riwayat aktivitas'];
        foreach (['config' => ['Konfigurasi', ['config.view']], 'wifi' => ['Wi-Fi', ['wifi.view_secret']],
            'calibration' => ['Kalibrasi', ['calibration.auto', 'calibration.manual']],
            'safety' => ['Alarm & keselamatan', ['alarms.view', 'faults.reset']],
            'ota' => ['Pembaruan firmware', ['firmware.deploy']]] as $key => [$label, $permissions]) {
            foreach ($permissions as $permission) if ($access->allows($request->user(), $device, $permission)) { $sections[$key] = $label; break; }
        }
        $section = (string) $request->query('section', 'live');
        abort_unless(isset($sections[$section]), 403);
        $config = in_array($section, ['live','measurement','config'], true) && $access->allows($request->user(), $device, 'config.view')
            ? DB::table('device_configs')->where('device_id', $device->id)->first() : null;
        $configData = $config ? json_decode($config->config, true, 64, JSON_THROW_ON_ERROR) : [];
        // Only these two stored defaults are exposed to measurement operators without config.view.
        // Age/online status does not invalidate the last database configuration.
        $measurementDefaults = [];
        if ($section === 'measurement' && $access->allows($request->user(), $device, 'measurements.start')) {
            $storedConfig = $config ?? DB::table('device_configs')->where('device_id', $device->id)->first();
            $storedValues = $storedConfig ? json_decode($storedConfig->config, true, 64, JSON_THROW_ON_ERROR) : [];
            $measurementDefaults = [
                'timeout_seconds' => isset($storedValues['measurement']['default_timeout_ms']) ? $storedValues['measurement']['default_timeout_ms'] / 1000 : null,
                'sample_interval_seconds' => isset($storedValues['measurement']['sample_event_interval_ms']) ? $storedValues['measurement']['sample_event_interval_ms'] / 1000 : null,
            ];
        }
        $activeAlarmCount = DB::table('device_alarms')->where('device_id', $device->id)->whereNull('cleared_at')->count();
        $alarms = DB::table('device_alarms')->where('device_id', $device->id)
            ->when(! in_array($section, ['live','measurement','safety'], true), fn ($q) => $q->whereNull('cleared_at'))
            ->orderByRaw('cleared_at IS NULL DESC')->orderByDesc('raised_at')->limit(20)->get();
        $measurements = $section === 'measurement' ? Measurement::query()->where('device_id', $device->id)->orderByDesc('created_at')->limit(15)->get() : collect();
        $firmware = $section === 'ota' && $request->user()->hasPermission('firmware.deploy', $device->current_owner_id) ? FirmwareFile::query()->where('status', 'released')->orderByDesc('created_at')->get() : collect();
        $deployments = $section === 'ota' ? FirmwareDeployment::query()->with(['command','initiator'])->where('device_id', $device->id)->when($request->filled('ota_status'), fn ($q) => $q->whereHas('command', fn ($c) => $c->where('status', $request->string('ota_status')->toString())))->orderByDesc('created_at')->orderByDesc('id')->paginate(10, ['*'], 'ota_page')->withQueryString() : collect();

        $readings = in_array($section, ['live','measurement','calibration','safety'], true)
            ? app(\App\Application\DeviceDashboardReadings::class)->forDevice($device) : [];
        // Filter before limiting so newer unrelated commands cannot hide sensor history.
        $commands = in_array($section, ['live','measurement'], true) ? DB::table('device_commands')->where('device_id', $device->id)
            ->when($section === 'live', fn ($q) => $q->whereIn('name', ['device.ping', 'device.restart', 'device.snapshot.read', 'sensor.read', 'sensor.stream.start', 'sensor.stream.stop']))
            ->select(['message_id', 'name', 'status', 'issued_at', 'published_at', 'accepted_at', 'terminal_at', 'error_code'])
            ->orderByDesc('created_at')->orderByDesc('message_id')->limit(20)->get() : collect();
        $activeCommand = $device->state?->active_operation_id
            ? DB::table('device_commands')->where('device_id', $device->id)->where('message_id', $device->state->active_operation_id)->first(['name']) : null;
        $activeOperation = $activeCommand ? \App\Support\OperatorLabels::operation($activeCommand->name)
            : ($device->state?->active_operation_id ? \App\Support\OperatorLabels::state($device->state?->fsm) : 'Tidak ada');
        $faultCodes = $alarms->whereNull('cleared_at')->where('latched', true)->pluck('code')->unique()->values()->all();
        $history = null;
        if ($section === 'history') {
            $history = app(\App\Support\ActivityHistory::class)->listing($request, $device);
            $historyMeasurements = $history['measurements']->getCollection();
            $terminalTimes = DB::table('device_commands')->where('device_id', $device->id)->where('name', 'measurement.start')
                ->whereIn('message_id', $historyMeasurements->pluck('id'))->pluck('terminal_at', 'message_id');
            $historyMeasurements->each(fn ($m) => $m->setAttribute('history_terminal_at', $terminalTimes[$m->id] ?? null));
        }
        $configLastReadAt = $section === 'config' && $access->allows($request->user(), $device, 'config.view')
            ? \App\Domain\Messaging\DeviceMessage::query()->where('device_id', $device->id)
                ->where('topic_kind', 'response')->where('name', 'config.read')->where('status', 'completed')
                ->orderByDesc('id')->first(['received_at'])?->received_at : null;
        $configRules = $section === 'config' ? \App\Application\CommandDataValidator::configRules() : [];
        $stream = $section === 'live' && $access->allows($request->user(), $device, 'devices.stream')
            ? app(\App\Application\DeviceStreamPresentation::class)->forDevice($device) : null;
        $measurementDetails = $section === 'measurement' ? app(\App\Support\MeasurementPresentation::class)->details($device, $measurements->first()) : ['data' => [], 'emit_samples' => null, 'ended_at' => null];
        $calibration = $section === 'calibration' ? app(\App\Support\CalibrationPresentation::class)->forDevice($device, $readings) : null;
        $safety = $section === 'safety' ? app(\App\Support\SafetyPresentation::class)->forDevice($device, $readings) : null;
        $toolCommands = [];
        foreach ($section === 'live' ? ['device.ping','device.restart'] : ($section === 'safety' ? ['fault.reset'] : []) as $toolName) {
            $toolCommands[$toolName] = DB::table('device_commands')->where('device_id', $device->id)->where('name', $toolName)
                ->orderByDesc('created_at')->orderByDesc('message_id')
                ->first(['message_id','name','status','issued_at','expires_at','published_at','terminal_at','error_code']);
        }
        $data = compact('device', 'config', 'configLastReadAt', 'configData', 'safety', 'toolCommands', 'alarms', 'measurements', 'commands', 'firmware', 'deployments', 'readings', 'configRules', 'cursor', 'section', 'sections', 'activeOperation', 'faultCodes', 'stream', 'activeAlarmCount', 'measurementDetails', 'measurementDefaults', 'history', 'calibration');
        if ($request->boolean('panels')) {
            return response()->json([
                'panels' => collect(match ($section) {
                    'live' => ['readings','history','status','stream'],
                    'measurement' => ['readings','history','status','measurement-control'],
                    'history' => ['history','status'],
                    'config' => ['configuration','status'],
                    'calibration' => ['calibration-context','status'],
                    'safety' => ['safety','history','status'],
                    'ota' => ['deployments','status'],
                    default => ['status'],
                })->mapWithKeys(fn ($panel) =>
                    [$panel => view('devices.panels.'.$panel, $data)->render()]),
                'cursor' => $cursor,
                'context' => ['status' => $device->status, 'online' => $device->state?->online_status,
                    'faults' => $faultCodes, 'fsm' => $device->state?->fsm, 'operation' => $device->state?->active_operation_id,
                    'assigned' => (bool) ($device->current_owner_id && $device->current_outlet_id)],
                'calibration' => $calibration,
                'safety' => $safety,
                'toolCommands' => $toolCommands,
                'serverTime' => now('UTC')->toISOString(),
                'config' => $section === 'config' && $config ? ['revision' => (int) $config->revision, 'values' => $configData] : null,
            ])->header('Cache-Control', 'private, no-store');
        }

        return view('devices.show', $data);
    }

    public function measurements(Request $request, DeviceAccessService $access)
    {
        abort_unless($request->user()->hasPermission('measurements.view'), 403);
        $query = Measurement::query()->with('device')->orderByDesc('completed_at')->orderByDesc('created_at');
        if (! $access->isGlobal($request->user(), 'measurements.view')) {
            $query->whereIn('owner_id', $access->ownerIds($request->user(), 'measurements.view'));
            if ($request->user()->devices()->exists()) {
                $query->whereIn('device_id', $request->user()->devices()->pluck('devices.id'));
            }
        }

        $measurements = $query->paginate(50);
        $outletNames = DB::table('outlets')->whereIn('id', $measurements->pluck('outlet_id')->filter())->pluck('name', 'id');
        return view('measurements.index', compact('measurements', 'outletNames'));
    }

    public function organizations(Request $request, DeviceAccessService $access)
    {
        abort_unless($request->user()->hasPermission('outlets.manage') || $request->user()->hasGlobalPermission('owners.manage'), 403);
        $owners = Owner::query()->withCount(['outlets'])->orderBy('name');
        $global = $request->user()->hasGlobalPermission('owners.manage') || $request->user()->hasGlobalPermission('outlets.manage');
        if (! $global) {
            $owners->whereIn('id', $access->ownerIds($request->user(), 'outlets.manage'));
        }

        return view('organizations.index', ['owners' => $owners->with('outlets')->get()]);
    }

    public function schedules(Request $request, DeviceAccessService $access)
    {
        $request->attributes->set('dashboard_access_snapshot', true);
        abort_unless($request->user()->hasPermission('schedules.view'), 403);
        $query = Schedule::query()->orderBy('next_run_at');
        if (! $access->isGlobal($request->user(), 'schedules.view')) {
            $query->whereIn('owner_id', $access->ownerIds($request->user(), 'schedules.view'));
        }
        $schedules = $query->get();
        $devices = Device::query()->with(['owner', 'outlet'])->orderBy('name');
        $access->constrainDevices($devices, $request->user());
        $devices = $devices->get();

        $scheduleIds = $schedules->pluck('id')->all();
        $scheduleRuns = $scheduleIds === []
            ? collect()
            : DB::table('schedule_runs')
                ->join('schedules', 'schedules.id', '=', 'schedule_runs.schedule_id')
                ->leftJoin('device_commands', 'device_commands.message_id', '=', 'schedule_runs.command_id')
                ->leftJoin('devices as sched_device', 'sched_device.id', '=', 'schedules.device_id')
                ->leftJoin('devices as cmd_device', 'cmd_device.id', '=', 'device_commands.device_id')
                ->leftJoin('measurements', 'measurements.id', '=', 'schedule_runs.command_id')
                ->whereIn('schedule_runs.schedule_id', $scheduleIds)
                ->select([
                    'schedule_runs.id',
                    'schedule_runs.schedule_id',
                    'schedule_runs.scheduled_for',
                    'schedule_runs.command_id',
                    'schedule_runs.status',
                    'schedule_runs.created_at',
                    'schedules.timezone as schedule_timezone',
                    'schedules.owner_id as schedule_owner_id',
                    'schedules.cron_rule as schedule_cron_rule',
                    'sched_device.name as schedule_device_name',
                    'sched_device.hardware_id as schedule_hardware_id',
                    'cmd_device.name as command_device_name',
                    'cmd_device.hardware_id as command_hardware_id',
                    'device_commands.status as command_status',
                    'device_commands.error_code as command_error_code',
                    'device_commands.terminal_at as command_terminal_at',
                    'measurements.status as measurement_status',
                    'measurements.quality as measurement_quality',
                    'measurements.nitrogen_percent_calculated as measurement_nitrogen',
                ])
                ->orderByDesc('schedule_runs.scheduled_for')
                ->orderByDesc('schedule_runs.created_at')
                ->limit(30)
                ->get();

        return view('schedules.index', ['schedules' => $schedules, 'devices' => $devices, 'scheduleRuns' => $scheduleRuns]);
    }

    public function firmware(Request $request, DeviceAccessService $access)
    {
        abort_unless($request->user()->hasPermission('firmware.view'), 403);
        $deployments = FirmwareDeployment::query()->with(['device.owner','device.outlet','command','initiator'])
            ->when($request->filled('ota_status'), fn ($q) => $q->whereHas('command', fn ($c) => $c->where('status', $request->string('ota_status')->toString())))
            ->when($request->filled('ota_query'), fn ($q) => $q->whereHas('device', fn ($d) => $d->where('name','like','%'.$request->string('ota_query')->toString().'%')->orWhereHas('outlet',fn($o)=>$o->where('name','like','%'.$request->string('ota_query')->toString().'%'))))
            ->orderByDesc('created_at')->orderByDesc('id');
        if (! $access->isGlobal($request->user(), 'firmware.view')) {
            $deployments->whereIn('device_id', $this->visibleDeviceIds($request, $access, 'firmware.view'));
        }

        return view('firmware.index', ['firmware' => FirmwareFile::query()->withCount('deployments')->orderByDesc('created_at')->orderByDesc('id')->paginate(12,['*'],'firmware_page')->withQueryString(), 'deployments' => $deployments->paginate(15,['*'],'ota_page')->withQueryString()]);
    }

    public function access(Request $request, DeviceAccessService $access)
    {
        $canManageUsers = $request->user()->hasPermission('users.manage_owner') || $request->user()->hasGlobalPermission('users.manage_global');
        $canManageClients = $request->user()->hasPermission('api_clients.manage');
        $canManageRoles = $request->user()->hasGlobalPermission('roles.manage');
        abort_unless($canManageUsers || $canManageClients || $canManageRoles, 403);

        $userGlobal = $request->user()->hasGlobalPermission('users.manage_global');
        $clientGlobal = $request->user()->hasGlobalPermission('api_clients.manage');
        $userOwnerIds = $access->ownerIds($request->user(), 'users.manage_owner');
        $clientOwnerIds = $access->ownerIds($request->user(), 'api_clients.manage');

        $users = collect();
        if ($canManageUsers) {
            $query = User::query()->with(['owners', 'devices'])->orderBy('name');
            if (! $userGlobal) $query->whereHas('owners', fn ($q) => $q->whereIn('owners.id', $userOwnerIds));
            $users = $query->get();
        }
        $clients = collect();
        if ($canManageClients) {
            $query = ApiClient::query()->with('outlets')->orderBy('name');
            if (! $clientGlobal) $query->whereHas('outlets', fn ($q) => $q->whereIn('outlets.owner_id', $clientOwnerIds));
            $clients = $query->get();
        }

        $roles = ($canManageUsers || $canManageRoles)
            ? DB::table('roles')->when(! $canManageRoles, fn ($q) => $q->where('scope_type', 'owner'))->orderBy('name')->get()
            : collect();
        $ownerIds = array_values(array_unique(array_merge($userOwnerIds, $clientOwnerIds)));
        $owners = Owner::query()->with('outlets')->orderBy('name');
        if (! $userGlobal && ! $clientGlobal && ! $canManageRoles) $owners->whereIn('id', $ownerIds);
        $owners = $owners->get();
        $devices = collect();
        if ($canManageUsers) {
            $query = Device::query()->orderBy('name');
            if (! $userGlobal) {
                $query->whereIn('current_owner_id', $userOwnerIds);
                if ($request->user()->devices()->exists()) $query->whereIn('id', $request->user()->devices()->pluck('devices.id'));
            }
            $devices = $query->get();
        }
        $permissions = $canManageRoles ? DB::table('permissions')->orderBy('key')->get() : collect();

        return view('access.index', compact('users', 'clients', 'roles', 'owners', 'devices', 'permissions', 'canManageUsers', 'canManageClients', 'canManageRoles'));
    }

    public function monitoring(Request $request, DeviceAccessService $access, QueueHealth $queueHealth)
    {
        abort_unless($request->user()->hasPermission('alarms.view') || $request->user()->hasPermission('audit.view'), 403);
        $deviceIds = $request->user()->hasPermission('alarms.view') ? $this->visibleDeviceIds($request, $access, 'alarms.view') : [];
        $alarms = DB::table('device_alarms')->join('devices', 'devices.id', '=', 'device_alarms.device_id')->whereIn('devices.id', $deviceIds)->select('device_alarms.*', 'devices.name as device_name', 'devices.current_owner_id as device_owner_id')->orderByRaw('device_alarms.cleared_at IS NULL DESC')->orderByDesc('raised_at')->limit(100)->get();
        $audit = collect();
        if ($request->user()->hasPermission('audit.view')) {
            $query = DB::table('audit_logs')->orderByDesc('id')->limit(100);
            if (! $access->isGlobal($request->user(), 'audit.view')) {
                $query->whereIn('owner_id', $access->ownerIds($request->user(), 'audit.view'));
            }
            $audit = $query->get();
        }
        $health = [
            'mqtt' => Cache::get('health:mqtt-worker', ['connected' => false, 'last_loop_at' => null]),
            'scheduler' => app(\App\Domain\Monitoring\SchedulerHealth::class)->snapshot(),
            ...$queueHealth->snapshot(),
            'failed_jobs' => DB::table('failed_jobs')->count(),
            'quarantine_last_hour' => DB::table('mqtt_quarantine_messages')->where('received_at', '>=', now('UTC')->subHour())->count(),
        ];

        return view('monitoring.index', compact('alarms', 'audit', 'health'));
    }

    public function commandAudit(Request $request, DeviceAccessService $access, CommandAuditLookup $lookup, AlarmAuditLookup $alarmLookup)
    {
        $request->attributes->set('dashboard_access_snapshot', true);
        abort_unless($request->user()->hasPermission('audit.view'), 403);

        $queryId = trim((string) $request->query('id', ''));
        $deviceId = trim((string) $request->query('device_id', ''));
        $status = trim((string) $request->query('status', ''));

        $result = null;
        $alarmResult = null;
        $lookupError = null;
        if ($queryId !== '') {
            if (! Str::isUuid($queryId)) {
                $lookupError = 'Format ID tidak valid. Masukkan UUID lengkap (36 karakter) untuk ID perintah atau ID alarm.';
            } else {
                $result = $lookup->find($request->user(), $queryId, $access);
                if ($result === null) {
                    $alarmResult = $alarmLookup->find($request->user(), $queryId, $access);
                }
                if ($result === null && $alarmResult === null) {
                    $lookupError = 'ID perintah atau ID alarm tidak ditemukan dalam cakupan akses Anda.';
                }
            }
        }

        $recentCommands = $lookup->recent(
            $request->user(),
            $access,
            $deviceId !== '' ? $deviceId : null,
            $status !== '' ? $status : null,
        );
        $recentAlarms = $alarmLookup->recent(
            $request->user(),
            $access,
            $deviceId !== '' ? $deviceId : null,
        );
        $visibleDevices = $lookup->visibleDevices($request->user(), $access);

        return response()
            ->view('audit.commands', compact('queryId', 'deviceId', 'status', 'result', 'alarmResult', 'lookupError', 'recentCommands', 'recentAlarms', 'visibleDevices'))
            ->header('Cache-Control', 'private, no-store');
    }

    private function visibleDeviceIds(Request $request, DeviceAccessService $access, string $permission = 'devices.view'): array
    {
        $query = Device::query()->select('id');
        $access->constrainDevices($query, $request->user(), $permission);

        return $query->pluck('id')->all();
    }
}
