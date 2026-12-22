<?php

use App\Http\Controllers\DashboardController;
use App\Http\Controllers\LoginController;
use Illuminate\Support\Facades\Route;

Route::middleware('guest')->group(function (): void {
    Route::get('/login', [LoginController::class, 'form'])->name('login');
    Route::post('/login', [LoginController::class, 'login'])->middleware('throttle:10,1');
});

Route::middleware(['auth', 'active.user'])->group(function (): void {
    Route::post('/logout', [LoginController::class, 'logout'])->name('logout');
    Route::get('/change-password', [LoginController::class, 'changePasswordForm'])->name('password.change.form');
    Route::post('/change-password', [LoginController::class, 'changePassword'])->name('password.change')->middleware('throttle:5,1');

    Route::middleware('password.changed')->group(function (): void {
        Route::get('/', [DashboardController::class, 'index'])->name('dashboard');
        Route::get('/dashboard-search', \App\Http\Controllers\DashboardSearchController::class)->middleware('throttle:60,1')->name('dashboard.search');
        Route::get('/devices/{device}', [DashboardController::class, 'device'])->name('devices.show');
        Route::get('/measurements', [DashboardController::class, 'measurements'])->name('measurements');
        Route::get('/organizations', [DashboardController::class, 'organizations'])->name('organizations');
        Route::get('/schedules', [DashboardController::class, 'schedules'])->name('schedules');
        Route::get('/firmware', [DashboardController::class, 'firmware'])->name('firmware');
        Route::get('/access', [DashboardController::class, 'access'])->name('access');
        Route::get('/monitoring', [DashboardController::class, 'monitoring'])->name('monitoring');
        Route::get('/audit/commands', [DashboardController::class, 'commandAudit'])->name('audit.commands');
    });
});

Route::get('/health/ready', function () {
    \DB::select('select 1');
    \Cache::put('ready-check', true, 10);

    return response()->json(['ready' => true]);
});
