<?php

namespace Tests\Integration;

use App\Domain\Fleet\Device;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\Infrastructure\CommitFirstMqttClient;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PhpMqtt\Client\ConnectionSettings;
use PhpMqtt\Client\MqttClient;
use Symfony\Component\Process\Process;
use Tests\TestCase;

/**
 * Opt in with NITROPURITY_CONSUMER_RESTART_INTEGRATION=1 and MQTT_HOST/MQTT_PORT.
 * Runs the real mqtt:consume command, restricted by a test launcher to one topic.
 * Commits synthetic rows to local nitropuritytest; deletes only those rows later.
 * Checks broker-side queuing during consumer downtime, not broker restart,
 * automatic reconnect, or a crash between database commit and MQTT PUBACK.
 */
final class MqttConsumerRestartTest extends TestCase
{
    public function test_real_consumer_receives_an_offline_response_after_process_restart(): void
    {
        if (getenv('NITROPURITY_CONSUMER_RESTART_INTEGRATION') !== '1') {
            $this->markTestSkipped('Set NITROPURITY_CONSUMER_RESTART_INTEGRATION=1 for the isolated consumer restart test.');
        }
        self::assertFalse($this->app->configurationIsCached());
        self::assertTrue($this->app->environment('testing'));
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

        $hardwareId = '02'.bin2hex(random_bytes(5));
        $deviceId = (string) Str::uuid();
        $topic = "nitropurity/{$hardwareId}/response";
        $clientId = 'np-res-'.bin2hex(random_bytes(8));
        $consumer = null;
        $sessionUsed = false;
        $created = false;
        $settings = (new ConnectionSettings())->setConnectTimeout(5)->setSocketTimeout(5)
            ->setKeepAliveInterval(30)->setUsername(config('mqtt.username'))->setPassword(config('mqtt.password'));
        if (config('mqtt.tls')) {
            $settings->setUseTls(true)->setTlsVerifyPeer(true)->setTlsVerifyPeerName(true)->setTlsCaFile(config('mqtt.ca_file'));
        }
        $publisher = new CommitFirstMqttClient(config('mqtt.host'), config('mqtt.port'), 'np-probe-'.bin2hex(random_bytes(6)), MqttClient::MQTT_3_1_1);
        $childEnv = [
            'APP_ENV' => 'testing', 'APP_DEBUG' => 'false', 'APP_KEY' => config('app.key'),
            'DB_CONNECTION' => 'mysql', 'DB_HOST' => '127.0.0.1', 'DB_PORT' => (string) $db->getConfig('port'),
            'DB_DATABASE' => 'nitropuritytest', 'DB_USERNAME' => 'np_test', 'DB_PASSWORD' => (string) $db->getConfig('password'),
            'DB_URL' => '', 'DB_SOCKET' => '', 'CACHE_STORE' => 'array', 'SESSION_DRIVER' => 'array', 'QUEUE_CONNECTION' => 'sync',
            'MQTT_HOST' => config('mqtt.host'), 'MQTT_PORT' => (string) config('mqtt.port'),
            'MQTT_USERNAME' => config('mqtt.username') ?? 'null', 'MQTT_PASSWORD' => config('mqtt.password') ?? 'null',
            'MQTT_TLS' => config('mqtt.tls') ? 'true' : 'false', 'MQTT_CA_FILE' => config('mqtt.ca_file') ?? 'null',
            'NITROPURITY_CONSUMER_RESTART_INTEGRATION' => '1',
        ];
        $startConsumer = function () use ($hardwareId, $clientId, $childEnv): Process {
            $process = new Process([PHP_BINARY, base_path('tests/Fixtures/ScopedMqttConsume.php'), $hardwareId, $clientId], base_path(), $childEnv);
            $process->setTimeout(90);
            $process->start();
            return $process;
        };

        try {
            self::assertFalse(Device::where('hardware_id', $hardwareId)->exists());
            $device = new Device(['hardware_id' => $hardwareId, 'name' => 'MQTT consumer restart test', 'status' => 'active']);
            $device->id = $deviceId;
            $device->save();
            $created = true;
            // Seed inbound preconditions only; no device command or queue job is sent.
            $warmup = $this->publishedPing($deviceId);
            $offline = $this->publishedPing($deviceId);
            $warmupRaw = $this->completedResponse($warmup->message_id);
            $offlineRaw = $this->completedResponse($offline->message_id);
            $publisher->connect($settings, true);

            $sessionUsed = true;
            $consumer = $startConsumer();
            $firstPid = $consumer->getPid();
            self::assertNotNull($firstPid);
            // "MQTT consumer started" precedes SUBACK. Establish readiness using
            // a real committed response instead of a timing assumption.
            $nextProbeAt = 0;
            $this->waitUntil(function () use ($publisher, $topic, $warmupRaw, $warmup, &$nextProbeAt): bool {
                if (DeviceCommand::findOrFail($warmup->message_id)->status === 'completed') {
                    return true;
                }
                if (hrtime(true) >= $nextProbeAt) {
                    $publisher->publish($topic, $warmupRaw, 1, false);
                    $publisher->waitForPublishAcknowledgement(10);
                    $nextProbeAt = hrtime(true) + 500_000_000;
                }
                return false;
            }, $consumer);
            self::assertSame(1, $db->table('device_messages')->where('message_id', $warmup->message_id)->count());
            // Realtime publication follows the message transaction. Let that
            // complete before stopping this worker so readiness is unambiguous.
            $this->waitUntil(fn () => $db->table('realtime_updates')->where('device_id', $deviceId)->count() === 1, $consumer);

            $consumer->stop(1);
            self::assertFalse($consumer->isRunning());
            self::assertSame('published', $offline->fresh()->status);
            self::assertSame(0, $db->table('device_messages')->where('message_id', $offline->message_id)->count());

            // Publish exactly once while the consumer is stopped, without retain.
            $publisher->publish($topic, $offlineRaw, 1, false);
            $publisher->waitForPublishAcknowledgement(10);
            self::assertSame('published', $offline->fresh()->status);
            self::assertSame(0, $db->table('device_messages')->where('message_id', $offline->message_id)->count());
            $publisher->disconnect();

            // No further publish is allowed: delivery must come from the session
            // the broker kept for this same client ID with cleanSession=false.
            $consumer = $startConsumer();
            self::assertNotNull($consumer->getPid());
            self::assertNotSame($firstPid, $consumer->getPid());
            $this->waitUntil(fn () => DeviceCommand::findOrFail($offline->message_id)->status === 'completed', $consumer);
            $this->waitUntil(fn () => $db->table('realtime_updates')->where('device_id', $deviceId)->count() === 2, $consumer);
            $consumer->stop(1);
            self::assertFalse($consumer->isRunning());

            DB::purge();
            $db = DB::connection();
            $stored = DeviceCommand::findOrFail($offline->message_id);
            self::assertSame('completed', $stored->status);
            self::assertNotNull($stored->terminal_at);
            self::assertNull($stored->error_code);
            self::assertSame(1, $db->table('device_messages')->where('device_id', $deviceId)->where('message_id', $offline->message_id)->where('status', 'completed')->count());
            self::assertSame(2, $db->table('device_messages')->where('device_id', $deviceId)->count());
            self::assertSame(2, $db->table('realtime_updates')->where('device_id', $deviceId)->count());
            self::assertSame(0, $db->table('mqtt_quarantine_messages')->where('hardware_id', $hardwareId)->count());
        } finally {
            try {
                $consumer?->stop(1);
            } finally {
                try {
                    if ($publisher->isConnected()) {
                        $publisher->disconnect();
                    }
                } finally {
                    try {
                        if ($sessionUsed) {
                            // Reset only this test's persistent session after its
                            // process has stopped. Never touch the normal worker ID.
                            $reset = new CommitFirstMqttClient(config('mqtt.host'), config('mqtt.port'), $clientId, MqttClient::MQTT_3_1_1);
                            try {
                                $reset->connect($settings, true);
                            } finally {
                                if ($reset->isConnected()) {
                                    $reset->disconnect();
                                }
                            }
                        }
                    } finally {
                        if ($created) {
                            $db->transaction(function () use ($db, $hardwareId, $deviceId): void {
                                $db->table('mqtt_quarantine_messages')->where('hardware_id', $hardwareId)->delete();
                                $db->table('devices')->where('id', $deviceId)->delete();
                            });
                        }
                    }
                }
            }
        }

        self::assertFalse(Device::whereKey($deviceId)->exists());
        foreach (['device_commands', 'device_messages', 'realtime_updates'] as $table) {
            self::assertSame(0, $db->table($table)->where('device_id', $deviceId)->count());
        }
    }

    private function publishedPing(string $deviceId): DeviceCommand
    {
        $issued = now('UTC')->toImmutable();
        $id = (string) Str::uuid();
        $payload = [
            'message_id' => $id, 'name' => 'device.ping',
            'issued_at' => $issued->format('Y-m-d\TH:i:s.v\Z'),
            'expires_at' => $issued->addSeconds(120)->format('Y-m-d\TH:i:s.v\Z'), 'data' => (object) [],
        ];
        $wire = json_encode($payload, JSON_THROW_ON_ERROR);
        return DeviceCommand::create([
            'message_id' => $id, 'device_id' => $deviceId, 'name' => 'device.ping',
            'payload' => $payload, 'wire_payload' => $wire, 'payload_hash' => hash('sha256', $wire),
            'status' => 'published', 'issued_at' => $issued, 'expires_at' => $issued->addSeconds(120),
            'published_at' => $issued, 'actor_type' => 'test', 'actor_id' => null,
        ]);
    }

    private function completedResponse(string $messageId): string
    {
        $response = json_decode(file_get_contents(base_path('../contracts/mqtt/fixtures/valid/response.device.ping.completed.json')), true, 512, JSON_THROW_ON_ERROR);
        $response['message_id'] = $messageId;
        $response['boot_id'] = (string) Str::uuid();
        $response['occurred_at'] = now('UTC')->format('Y-m-d\TH:i:s.v\Z');
        return json_encode($response, JSON_THROW_ON_ERROR);
    }

    private function waitUntil(callable $condition, Process $consumer): void
    {
        $deadline = hrtime(true) + 20_000_000_000;
        while (!$condition()) {
            $consumer->checkTimeout();
            if (!$consumer->isRunning()) {
                self::fail('The isolated Artisan consumer stopped unexpectedly.');
            }
            if (hrtime(true) >= $deadline) {
                self::fail('Timed out waiting for the isolated Artisan consumer.');
            }
            usleep(50_000);
        }
    }
}
