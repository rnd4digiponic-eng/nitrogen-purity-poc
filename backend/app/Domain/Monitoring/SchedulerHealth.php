<?php

namespace App\Domain\Monitoring;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;

final class SchedulerHealth
{
    public const TASKS = ['commands:reconcile-timeouts', 'schedules:dispatch-due'];
    public const STALE_AFTER_SECONDS = 180;

    public function tick(): void
    {
        Cache::put('health:scheduler:tick', now('UTC')->toISOString(), 86400);
    }

    public function completed(string $task, bool $successful): void
    {
        Cache::put('health:scheduler:'.$task, [
            'successful' => $successful,
            'finished_at' => now('UTC')->toISOString(),
        ], 86400);
    }

    public function snapshot(): array
    {
        try {
            $tick = Cache::get('health:scheduler:tick');
            $running = $this->fresh($tick);
            $healthy = $running;
            $tasks = [];
            foreach (self::TASKS as $task) {
                $result = Cache::get('health:scheduler:'.$task);
                $fresh = $this->fresh($result['finished_at'] ?? null);
                $status = $result === null ? 'unknown'
                    : (! $fresh ? 'stale' : ($result['successful'] === true ? 'ok' : 'failed'));
                $tasks[$task] = ['status' => $status, 'finished_at' => $result['finished_at'] ?? null];
                $healthy = $healthy && $status === 'ok';
            }

            return [
                'status' => $healthy ? 'healthy' : ($running ? 'degraded' : 'unavailable'),
                'last_tick_at' => $tick,
                'stale_after_seconds' => self::STALE_AFTER_SECONDS,
                'tasks' => $tasks,
            ];
        } catch (\Throwable) {
            // Monitoring must not expose cache credentials or turn a cache outage into "healthy".
            return ['status' => 'unavailable', 'last_tick_at' => null,
                'stale_after_seconds' => self::STALE_AFTER_SECONDS, 'tasks' => []];
        }
    }

    private function fresh(?string $timestamp): bool
    {
        if ($timestamp === null) {
            return false;
        }
        $age = CarbonImmutable::parse($timestamp)->diffInSeconds(now('UTC'), false);

        return $age >= 0 && $age <= self::STALE_AFTER_SECONDS;
    }
}
