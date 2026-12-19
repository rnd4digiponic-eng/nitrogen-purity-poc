<?php

namespace App\Domain\Monitoring;

use Illuminate\Support\Facades\Queue;

final class QueueHealth
{
    /** @return array{queue_connection: string, queue_name: string, queue_depth: int|null} */
    public function snapshot(): array
    {
        $connection = config('queue.default');
        $name = config("queue.connections.{$connection}.queue", 'default');

        try {
            $depth = config("queue.connections.{$connection}.driver") === 'sync'
                ? 0 : Queue::connection($connection)->size($name);
        } catch (\Throwable) {
            // An unavailable queue must not look like an empty queue.
            $depth = null;
        }

        return ['queue_connection' => $connection, 'queue_name' => $name, 'queue_depth' => $depth];
    }
}
