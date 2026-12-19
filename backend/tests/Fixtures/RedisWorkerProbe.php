<?php

namespace Tests\Fixtures;

use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Redis;

final class RedisWorkerProbe implements ShouldQueue
{
    use Queueable;

    public function __construct(public string $markerKey, public string $token) {}

    public function handle(): void
    {
        Redis::connection('default')->setex($this->markerKey, 60, json_encode([
            'token' => $this->token,
            'pid' => getmypid(),
        ], JSON_THROW_ON_ERROR));
    }
}
