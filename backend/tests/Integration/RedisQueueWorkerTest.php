<?php

namespace Tests\Integration;

use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Redis;
use Symfony\Component\Process\Process;
use Tests\Fixtures\RedisWorkerProbe;
use Tests\TestCase;

/**
 * Opt in with NITROPURITY_REDIS_INTEGRATION=1 on a local development machine.
 * Uses PhpRedis and 127.0.0.1:6379, database 14, with a random per-run prefix.
 * No MySQL, MQTT, or device jobs are used. Only this run's Redis keys are cleared.
 */
final class RedisQueueWorkerTest extends TestCase
{
    public function test_a_redis_job_is_processed_by_a_separate_worker(): void
    {
        if (getenv('NITROPURITY_REDIS_INTEGRATION') !== '1') {
            $this->markTestSkipped('Set NITROPURITY_REDIS_INTEGRATION=1 to test the local Redis worker.');
        }

        self::assertFalse($this->app->configurationIsCached(), 'Remove the test environment configuration cache first.');
        self::assertTrue(extension_loaded('redis'), 'The PhpRedis extension is required.');

        $token = bin2hex(random_bytes(16));
        $prefix = 'nitropurity-integration:'.$token.':';
        $queueName = 'worker-probe';
        $markerKey = 'worker-result';

        config([
            'database.redis.client' => 'phpredis',
            'database.redis.options.prefix' => $prefix,
            'database.redis.default' => [
                'host' => '127.0.0.1',
                'port' => 6379,
                'password' => null,
                'database' => 14,
                'timeout' => 5,
                'read_timeout' => 10,
            ],
            'queue.connections.redis.connection' => 'default',
        ]);

        $redis = Redis::connection('default');
        $queue = Queue::connection('redis');

        try {
            self::assertSame(0, (int) $redis->exists($markerKey));
            $queue->push(new RedisWorkerProbe($markerKey, $token), '', $queueName);
            self::assertSame(1, $queue->size($queueName));
            self::assertSame(0, (int) $redis->exists($markerKey), 'The job must wait for a worker.');

            $worker = new Process([
                PHP_BINARY, base_path('artisan'), 'queue:work', 'redis',
                '--queue='.$queueName, '--once', '--sleep=0', '--tries=1',
                '--timeout=10', '--no-interaction',
            ], base_path(), [
                'APP_ENV' => 'testing',
                'APP_DEBUG' => 'false',
                'DB_CONNECTION' => 'sqlite',
                'DB_DATABASE' => ':memory:',
                'DB_URL' => '',
                'CACHE_STORE' => 'array',
                'SESSION_DRIVER' => 'array',
                'QUEUE_CONNECTION' => 'redis',
                'QUEUE_FAILED_DRIVER' => 'null',
                'REDIS_QUEUE_CONNECTION' => 'default',
                'REDIS_CLIENT' => 'phpredis',
                'REDIS_HOST' => '127.0.0.1',
                'REDIS_PORT' => '6379',
                'REDIS_DB' => '14',
                'REDIS_URL' => '',
                'REDIS_PASSWORD' => 'null',
                'REDIS_PREFIX' => $prefix,
            ]);
            $worker->setTimeout(25);
            $worker->run();

            self::assertTrue($worker->isSuccessful(), $worker->getOutput().$worker->getErrorOutput());
            $result = json_decode((string) $redis->get($markerKey), true, 512, JSON_THROW_ON_ERROR);
            self::assertSame($token, $result['token']);
            self::assertGreaterThan(0, $result['pid']);
            self::assertNotSame(getmypid(), $result['pid'], 'The job must execute in a separate PHP process.');
            self::assertSame(0, $queue->size($queueName));
        } finally {
            // clear() targets only this queue under this run's random prefix.
            try {
                $queue->clear($queueName);
            } finally {
                $redis->del($markerKey);
            }
        }
    }
}
