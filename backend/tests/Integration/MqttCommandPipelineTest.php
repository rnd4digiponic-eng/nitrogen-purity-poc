<?php

namespace Tests\Integration;

use App\Application\CreateDeviceCommandService;
use App\Domain\Fleet\Device;
use App\Domain\Fleet\DeviceStateProjection;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\Infrastructure\CommitFirstMqttClient;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use PhpMqtt\Client\ConnectionSettings;
use PhpMqtt\Client\MqttClient;
use PhpMqtt\Client\Repositories\MemoryRepository;
use Symfony\Component\Process\Process;
use Tests\TestCase;

/**
 * Explicit opt-in with NITROPURITY_PIPELINE_INTEGRATION=1 and MQTT_HOST/MQTT_PORT.
 * Uses local MySQL nitropuritytest and Redis database 14 with a per-run prefix.
 * Commits fixture data, runs a real queue worker and a bounded consumer process,
 * then removes only this run's records/queue. No migrations or flush commands.
 * Does not test HTTP authorization, firmware, worker restarts, or crash recovery.
 */
final class MqttCommandPipelineTest extends TestCase
{
    public function test_a_queued_command_round_trip_is_committed_by_separate_workers(): void
    {
        if (getenv('NITROPURITY_PIPELINE_INTEGRATION') !== '1') {
            $this->markTestSkipped('Set NITROPURITY_PIPELINE_INTEGRATION=1 to run the isolated command pipeline.');
        }
        self::assertFalse($this->app->configurationIsCached());
        self::assertTrue($this->app->environment('testing'));
        self::assertTrue(extension_loaded('redis'));
        self::assertNotEmpty(getenv('MQTT_HOST'));
        self::assertNotEmpty(getenv('MQTT_PORT'));
        $db = DB::connection();
        self::assertSame('mysql', $db->getDriverName());
        self::assertSame('127.0.0.1', $db->getConfig('host'));
        self::assertSame(0, $db->transactionLevel());
        $identity = $db->selectOne('SELECT DATABASE() AS db_name, CURRENT_USER() AS db_user');
        self::assertSame('nitropuritytest', $identity->db_name);
        self::assertSame('np_test@127.0.0.1', $identity->db_user);
        foreach (['devices', 'device_state_projections', 'device_commands', 'device_messages', 'realtime_updates', 'mqtt_quarantine_messages'] as $table) {
            $metadata = $db->selectOne('SELECT ENGINE AS engine FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?', [$table]);
            self::assertSame('InnoDB', $metadata?->engine, "Required transactional table: {$table}");
        }

        $prefix = 'np-pipeline:'.bin2hex(random_bytes(16)).':';
        $queueName = 'pipeline';
        config([
            'queue.default' => 'redis',
            'queue.connections.redis.connection' => 'default',
            'queue.connections.redis.queue' => $queueName,
            'database.redis.client' => 'phpredis',
            'database.redis.options.prefix' => $prefix,
            'database.redis.default' => ['host' => '127.0.0.1', 'port' => 6379, 'password' => null, 'database' => 14, 'timeout' => 5, 'read_timeout' => 10],
        ]);
        $queue = Queue::connection('redis');
        $hardwareId = '02'.bin2hex(random_bytes(5));
        $deviceId = (string) Str::uuid();
        $commandTopic = "nitropurity/{$hardwareId}/command";
        $responseTopic = "nitropurity/{$hardwareId}/response";
        $worker = $consumer = null;
        $created = false;
        $repository = new MemoryRepository();
        $simulator = new CommitFirstMqttClient(config('mqtt.host'), config('mqtt.port'), 'np-sim-'.bin2hex(random_bytes(6)), MqttClient::MQTT_3_1_1, $repository);
        $settings = (new ConnectionSettings())->setConnectTimeout(5)->setSocketTimeout(5)
            ->setKeepAliveInterval(30)->setUsername(config('mqtt.username'))->setPassword(config('mqtt.password'));
        if (config('mqtt.tls')) {
            $settings->setUseTls(true)->setTlsVerifyPeer(true)->setTlsVerifyPeerName(true)->setTlsCaFile(config('mqtt.ca_file'));
        }
        $childEnv = [
            'APP_ENV' => 'testing', 'APP_DEBUG' => 'false', 'APP_KEY' => config('app.key'),
            'DB_CONNECTION' => 'mysql', 'DB_HOST' => '127.0.0.1', 'DB_PORT' => (string) $db->getConfig('port'),
            'DB_DATABASE' => 'nitropuritytest', 'DB_USERNAME' => 'np_test', 'DB_PASSWORD' => (string) $db->getConfig('password'),
            'DB_URL' => '', 'DB_SOCKET' => '', 'CACHE_STORE' => 'array', 'SESSION_DRIVER' => 'array',
            'QUEUE_CONNECTION' => 'redis', 'QUEUE_FAILED_DRIVER' => 'null', 'REDIS_QUEUE_CONNECTION' => 'default', 'REDIS_QUEUE' => $queueName,
            'REDIS_CLIENT' => 'phpredis', 'REDIS_HOST' => '127.0.0.1', 'REDIS_PORT' => '6379', 'REDIS_DB' => '14',
            'REDIS_URL' => '', 'REDIS_PASSWORD' => 'null', 'REDIS_PREFIX' => $prefix,
            'MQTT_HOST' => config('mqtt.host'), 'MQTT_PORT' => (string) config('mqtt.port'),
            'MQTT_USERNAME' => config('mqtt.username') ?? 'null', 'MQTT_PASSWORD' => config('mqtt.password') ?? 'null',
            'MQTT_TLS' => config('mqtt.tls') ? 'true' : 'false', 'MQTT_CA_FILE' => config('mqtt.ca_file') ?? 'null',
            'MQTT_NAMESPACE' => 'nitropurity', 'MQTT_PUBLISHER_CLIENT_PREFIX' => 'np-worker-probe',
            'NITROPURITY_PIPELINE_INTEGRATION' => '1',
        ];

        try {
            self::assertSame(0, $queue->size($queueName));
            self::assertFalse(Device::where('hardware_id', $hardwareId)->exists());
            $device = new Device(['hardware_id' => $hardwareId, 'name' => 'MQTT pipeline test', 'status' => 'active']);
            $device->id = $deviceId;
            $device->save();
            $created = true;
            DeviceStateProjection::create(['device_id' => $deviceId, 'online_status' => 'online', 'fsm' => 'idle']);

            $receivedWire = null;
            $simulator->onDurableMessage(function (string $topic, string $raw) use ($commandTopic, &$receivedWire): void {
                self::assertSame($commandTopic, $topic);
                $receivedWire = $raw;
            });
            $simulator->connect($settings, true);
            $simulator->subscribe($commandTopic, null, 1);
            $this->waitUntil(fn () => $repository->countPendingOutgoingMessages() === 0, $simulator);
            $subscriptions = $repository->getSubscriptionsMatchingTopic($commandTopic);
            self::assertCount(1, $subscriptions);
            self::assertSame(1, array_values($subscriptions)[0]->getQualityOfServiceLevel());

            $db->beginTransaction();
            $command = app(CreateDeviceCommandService::class)->create($device, 'device.ping', [], 'test', null, 120);
            self::assertSame(0, $queue->size($queueName), 'Dispatch must wait until the outer transaction commits.');
            $db->commit();
            self::assertSame(1, $queue->size($queueName));
            self::assertSame('queued', $command->fresh()->status);

            $consumer = new Process([PHP_BINARY, base_path('tests/Fixtures/MqttPipelineConsumer.php'), $hardwareId, $command->message_id], base_path(), $childEnv);
            $consumer->setTimeout(65);
            $consumer->start();
            $this->waitUntil(function () use ($consumer): bool {
                if (str_contains($consumer->getOutput(), "READY\n")) {
                    return true;
                }
                self::assertTrue($consumer->isRunning(), 'Consumer stopped before subscription readiness. '.$consumer->getErrorOutput());
                return false;
            });

            $worker = new Process([
                PHP_BINARY, base_path('artisan'), 'queue:work', 'redis', '--queue='.$queueName,
                '--once', '--sleep=0', '--tries=1', '--timeout=20', '--no-interaction',
            ], base_path(), $childEnv);
            $worker->setTimeout(30);
            $worker->run();
            self::assertTrue($worker->isSuccessful(), 'The publishing worker did not exit successfully.');
            $this->waitUntil(function () use (&$receivedWire): bool { return $receivedWire !== null; }, $simulator);
            self::assertSame($command->wire_payload, $receivedWire);
            $command->refresh();
            self::assertSame('published', $command->status);
            self::assertNotNull($command->published_at);
            self::assertSame(0, $queue->size($queueName));

            $response = json_decode(file_get_contents(base_path('../contracts/mqtt/fixtures/valid/response.device.ping.completed.json')), true, 512, JSON_THROW_ON_ERROR);
            $response['message_id'] = $command->message_id;
            $response['boot_id'] = (string) Str::uuid();
            $response['occurred_at'] = now('UTC')->format('Y-m-d\TH:i:s.v\Z');
            $simulator->publish($responseTopic, json_encode($response, JSON_THROW_ON_ERROR), 1, false);
            // Do not use waitForPublishAcknowledgement on a client with subscriptions.
            $this->waitUntil(fn () => $repository->countPendingOutgoingMessages() === 0, $simulator);
            $this->waitUntil(fn () => !$consumer->isRunning());
            self::assertTrue($consumer->isSuccessful(), 'Consumer failed. '.$consumer->getErrorOutput());
            self::assertStringContainsString("PROCESSED\n", $consumer->getOutput());

            // Reconnect to observe committed rows after the consumer has exited.
            DB::purge();
            $db = DB::connection();
            $stored = DeviceCommand::findOrFail($command->message_id);
            self::assertSame('completed', $stored->status);
            self::assertNotNull($stored->terminal_at);
            self::assertNull($stored->error_code);
            self::assertSame(1, $db->table('device_messages')->where('device_id', $deviceId)->where('message_id', $command->message_id)->where('status', 'completed')->count());
            self::assertSame(1, $db->table('realtime_updates')->where('device_id', $deviceId)->count());
            self::assertSame(0, $db->table('mqtt_quarantine_messages')->where('hardware_id', $hardwareId)->count());
        } finally {
            // Stop both children before touching their queue or database records.
            try {
                $worker?->stop(1);
            } finally {
                try {
                    $consumer?->stop(1);
                } finally {
                    try {
                        if ($simulator->isConnected()) {
                            $simulator->disconnect();
                        }
                    } finally {
                        try {
                            $queue->clear($queueName); // Only this run's random Redis prefix.
                        } finally {
                            if ($db->transactionLevel() > 0) {
                                $db->rollBack(0);
                            }
                            if ($created) {
                                $db->transaction(function () use ($db, $deviceId, $hardwareId): void {
                                    $db->table('mqtt_quarantine_messages')->where('hardware_id', $hardwareId)->delete();
                                    // Foreign keys cascade only this synthetic device's dependent rows.
                                    $db->table('devices')->where('id', $deviceId)->delete();
                                });
                            }
                        }
                    }
                }
            }
        }

        foreach (['device_state_projections', 'device_commands', 'device_messages', 'realtime_updates'] as $table) {
            self::assertSame(0, $db->table($table)->where('device_id', $deviceId)->count());
        }
        self::assertFalse(Device::whereKey($deviceId)->exists());
        self::assertSame(0, $queue->size($queueName));
    }

    private function waitUntil(callable $condition, ?CommitFirstMqttClient $client = null): void
    {
        $started = microtime(true);
        $deadline = hrtime(true) + 10_000_000_000;
        while (!$condition()) {
            if (hrtime(true) >= $deadline) {
                self::fail('Timed out waiting for the isolated pipeline.');
            }
            $client?->loopOnce($started);
            usleep(20_000);
        }
    }
}
