<?php

namespace App\Console\Commands;

use App\Domain\Monitoring\SchedulerHealth;
use Illuminate\Console\Command;

final class SchedulerHealthCheck extends Command
{
    protected $signature = 'scheduler:health';
    protected $description = 'Membaca heartbeat scheduler dan hasil dua tugas per menit; tidak menjalankan tugas.';

    public function handle(SchedulerHealth $health): int
    {
        $snapshot = $health->snapshot();
        $this->line(json_encode($snapshot, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

        return $snapshot['status'] === 'healthy' ? self::SUCCESS : self::FAILURE;
    }
}
