<?php

use App\Http\Controllers\Api\ApiClientController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\ConfigurationController;
use App\Http\Controllers\Api\DeviceCommandController;
use App\Http\Controllers\Api\FleetController;
use App\Http\Controllers\Api\FirmwareController;
use App\Http\Controllers\Api\IdentityController;
use App\Http\Controllers\Api\MonitoringController;
use App\Http\Controllers\Api\MeasurementController;
use App\Http\Controllers\Api\OwnerOutletController;
use App\Http\Controllers\Api\PosMeasurementController;
use App\Http\Controllers\Api\RealtimeController;
use App\Http\Controllers\Api\ScheduleController;
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function (): void {
    Route::post('/auth/login', [AuthController::class, 'login'])->middleware('web');

    Route::middleware(['web', 'auth', 'active.user'])->group(function (): void {
        Route::post('/auth/logout', [AuthController::class, 'logout']);
        Route::get('/me', [AuthController::class, 'me']);
        Route::post('/me/password', [AuthController::class, 'changePassword'])->middleware('throttle:5,1');

        Route::middleware('password.changed')->group(function (): void {
        Route::get('/commands/{messageId}', [DeviceCommandController::class, 'show'])->middleware('permission:devices.view');
        Route::get('/realtime/stream', [RealtimeController::class, 'stream'])->middleware([\App\Http\Middleware\CacheDashboardAccess::class, 'permission:devices.view', 'throttle:120,1']);

        Route::get('/owners', [OwnerOutletController::class, 'owners'])->middleware('permission:owners.manage');
        Route::post('/owners', [OwnerOutletController::class, 'storeOwner'])->middleware('permission:owners.manage');
        Route::patch('/owners/{owner}', [OwnerOutletController::class, 'updateOwner'])->middleware('permission:owners.manage');
        Route::get('/owners/{owner}/outlets', [OwnerOutletController::class, 'outlets'])->middleware('permission:outlets.manage');
        Route::post('/owners/{owner}/outlets', [OwnerOutletController::class, 'storeOutlet'])->middleware('permission:outlets.manage');
        Route::patch('/owners/{owner}/outlets/{outlet}', [OwnerOutletController::class, 'updateOutlet'])->middleware('permission:outlets.manage');
        Route::get('/users', [IdentityController::class, 'users']);
        Route::post('/users', [IdentityController::class, 'storeUser']);
        Route::patch('/users/{user}', [IdentityController::class, 'updateUser']);
        Route::post('/users/{user}/reset-password', [IdentityController::class, 'resetPassword']);
        Route::get('/roles', [IdentityController::class, 'roles'])->middleware('permission:roles.manage');
        Route::get('/permissions', [IdentityController::class, 'permissions'])->middleware('permission:roles.manage');
        Route::post('/roles', [IdentityController::class, 'storeRole'])->middleware('permission:roles.manage');
        Route::patch('/roles/{role}', [IdentityController::class, 'updateRole'])->middleware('permission:roles.manage');
        Route::get('/devices', [FleetController::class, 'index'])->middleware('permission:devices.view');
        Route::post('/devices', [FleetController::class, 'store'])->middleware('permission:devices.assign');
        Route::get('/devices/{device}', [FleetController::class, 'show'])->middleware('permission:devices.view');
        Route::patch('/devices/{device}', [FleetController::class, 'update'])->middleware('permission:devices.assign');
        Route::post('/devices/{device}/assign', [FleetController::class, 'assign'])->middleware('permission:devices.assign');
        Route::get('/devices/{device}/measurements', [FleetController::class, 'measurements'])->middleware('permission:measurements.view');
        Route::get('/measurements/export', [MeasurementController::class, 'export'])->middleware(['permission:measurements.export', 'throttle:10,1']);
        Route::get('/devices/{device}/config', [ConfigurationController::class, 'config'])->middleware('permission:config.view');
        Route::get('/devices/{device}/wifi', [ConfigurationController::class, 'wifi'])->middleware(['permission:wifi.view_secret', 'throttle:30,1']);

        $commands = [
            ['post', '/devices/{device}/ping', 'device.ping', 'devices.control'],
            ['post', '/devices/{device}/snapshot', 'device.snapshot.read', 'devices.view_live'],
            ['post', '/devices/{device}/measurements', 'measurement.start', 'measurements.start'],
            ['post', '/devices/{device}/measurements/{id}/cancel', 'measurement.cancel', 'measurements.cancel'],
            ['post', '/devices/{device}/sensor/read', 'sensor.read', 'devices.view_live'],
            ['post', '/devices/{device}/sensor-stream', 'sensor.stream.start', 'devices.stream'],
            ['delete', '/devices/{device}/sensor-stream', 'sensor.stream.stop', 'devices.stream'],
            ['post', '/devices/{device}/config/refresh', 'config.read', 'config.view'],
            ['patch', '/devices/{device}/config', 'config.update', 'config.update'],
            ['post', '/devices/{device}/wifi/refresh', 'wifi.config.read', 'wifi.view_secret'],
            ['patch', '/devices/{device}/wifi/{slot}', 'wifi.config.update', 'wifi.update'],
            ['post', '/devices/{device}/calibrations/auto', 'calibration.auto.start', 'calibration.auto'],
            ['post', '/devices/{device}/calibrations/manual', 'calibration.manual.apply', 'calibration.manual'],
            ['post', '/devices/{device}/faults/reset', 'fault.reset', 'faults.reset'],
            ['post', '/devices/{device}/restart', 'device.restart', 'devices.restart'],
        ];
        foreach ($commands as [$method, $uri, $name, $permission]) {
            Route::$method($uri, [DeviceCommandController::class, 'create'])
                ->defaults('name', $name)->middleware("permission:{$permission}");
        }

        Route::get('/api-clients', [ApiClientController::class, 'index'])->middleware('permission:api_clients.manage');
        Route::post('/api-clients', [ApiClientController::class, 'store'])->middleware('permission:api_clients.manage');
        Route::patch('/api-clients/{c}', [ApiClientController::class, 'update'])->middleware('permission:api_clients.manage');
        Route::post('/api-clients/{c}/rotate-token', [ApiClientController::class, 'rotate'])->middleware('permission:api_clients.manage');
        Route::delete('/api-clients/{c}', [ApiClientController::class, 'destroy'])->middleware('permission:api_clients.manage');
        Route::get('/firmware', [FirmwareController::class, 'index'])->middleware('permission:firmware.view');
        Route::post('/firmware', [FirmwareController::class, 'store'])->middleware('permission:firmware.manage');
        Route::get('/firmware/{firmware}', [FirmwareController::class, 'show'])->middleware('permission:firmware.view');
        Route::post('/firmware/{firmware}/promote', [FirmwareController::class, 'promote'])->middleware('permission:firmware.manage');
        Route::patch('/firmware/{firmware}', [FirmwareController::class, 'update'])->middleware('permission:firmware.manage');
        Route::delete('/firmware/{firmware}', [FirmwareController::class, 'destroy'])->middleware('permission:firmware.manage');
        Route::get('/firmware/{firmware}/download', [FirmwareController::class, 'download'])->middleware('permission:firmware.download');
        Route::get('/devices/{device}/firmware-deployments/review', [FirmwareController::class, 'review'])->middleware('permission:firmware.deploy');
        Route::post('/devices/{device}/firmware-deployments', [FirmwareController::class, 'deploy'])->middleware('permission:firmware.deploy');
        Route::get('/firmware-deployments/{deployment}', [FirmwareController::class, 'deployment'])->middleware('permission:firmware.view');
        Route::get('/schedules', [ScheduleController::class, 'index'])->middleware('permission:schedules.view');
        Route::post('/schedules', [ScheduleController::class, 'store'])->middleware('permission:schedules.manage');
        Route::patch('/schedules/{schedule}', [ScheduleController::class, 'update'])->middleware('permission:schedules.manage');
        Route::delete('/schedules/{schedule}', [ScheduleController::class, 'destroy'])->middleware('permission:schedules.manage');
        Route::get('/schedule-runs', [ScheduleController::class, 'runs'])->middleware('permission:schedules.view');
        Route::get('/alarms', [MonitoringController::class, 'alarms'])->middleware('permission:alarms.view');
        Route::get('/audit-logs', [MonitoringController::class, 'audit'])->middleware('permission:audit.view');
        Route::get('/system/health', [MonitoringController::class, 'health'])->middleware('permission:audit.view');
        });
    });

    Route::get('/device-firmware-download/{token}', [FirmwareController::class, 'deviceDownload'])
        ->name('firmware.device-download')->middleware('throttle:30,1');
    Route::get('/pos/outlets/{outlet}/nitrogen-purity/latest', [PosMeasurementController::class, 'latest'])
        ->middleware(['pos.client', 'throttle:120,1']);
});
