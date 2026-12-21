<?php

use App\Domain\Monitoring\SchedulerHealth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schedule;

Schedule::call(fn () => app(SchedulerHealth::class)->tick())
    ->everyMinute()->name('scheduler:heartbeat')->onOneServer();

// A heartbeat alone cannot prove that either command completed successfully.
foreach (SchedulerHealth::TASKS as $task) {
    Schedule::command($task)->everyMinute()->onOneServer()->withoutOverlapping()
        ->onSuccess(fn () => app(SchedulerHealth::class)->completed($task, true))
        ->onFailure(fn () => app(SchedulerHealth::class)->completed($task, false));
}

Schedule::command('faults:auto-reset-temperature')->everyMinute()->onOneServer()->withoutOverlapping();

Schedule::command('queue:prune-failed --hours=168')->daily()->onOneServer();
Schedule::call(fn () => DB::table('firmware_download_tokens')->where('expires_at', '<', now('UTC'))->delete())
    ->hourly()->name('firmware-download-tokens:prune')->onOneServer();
