<?php

namespace Tests\Integration;

use App\Domain\Fleet\Device;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\IncomingMessageProcessor;
use App\Domain\Messaging\Infrastructure\CommitFirstMqttClient;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PhpMqtt\Client\ConnectionSettings;
use PhpMqtt\Client\MqttClient;
use PhpMqtt\Client\Repositories\MemoryRepository;
use Tests\TestCase;

/**
 * Explicit opt-in: NITROPURITY_MQTT_INTEGRATION=1, with MQTT_HOST/MQTT_PORT.
 * Requires the existing local MySQL nitropuritytest schema and np_test account.
 * Publishes synthetic responses only, with clean sessions and retain=false.
 * An outer transaction rolls back all fixture rows; no migrations are run.
 * This does NOT test durable commits, worker restart, or the Artisan consumer.
 */
final class MqttInboundResponseTest extends TestCase
{
    public function test_a_broker_response_updates_a_command_and_duplicate_is_ignored(): void
    {
        if (getenv('NITROPURITY_MQTT_INTEGRATION') !== '1') {
            $this->markTestSkipped('Set NITROPURITY_MQTT_INTEGRATION=1 to test an explicitly selected broker and local MySQL.');
        }

        self::assertFalse($this->app->configurationIsCached());
        self::assertTrue($this->app->environment('testing'));
        self::assertNotEmpty(getenv('MQTT_HOST'), 'Select the test broker explicitly.');
        self::assertNotEmpty(getenv('MQTT_PORT'), 'Select the test broker port explicitly.');

        $db = DB::connection();
        self::assertSame('mysql', $db->getDriverName());
        self::assertSame('127.0.0.1', $db->getConfig('host'));
        self::assertSame(0, $db->transactionLevel());
        $identity = $db->selectOne('SELECT DATABASE() AS db_name, CURRENT_USER() AS db_user');
        self::assertSame('nitropuritytest', $identity->db_name);
        self::assertSame('np_test@127.0.0.1', $identity->db_user);

        // Rollback is reliable only for transactional tables.
        foreach (['devices', 'device_commands', 'device_messages', 'device_state_projections', 'realtime_updates', 'mqtt_quarantine_messages'] as $table) {
            $metadata = $db->selectOne(
                'SELECT ENGINE AS engine FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?',
                [$table],
            );
            self::assertSame('InnoDB', $metadata?->engine, "Required transactional table: {$table}");
        }

        $hardwareId = '02'.bin2hex(random_bytes(5));
        $topic = "nitropurity/{$hardwareId}/response";
        $messageId = (string) Str::uuid();
        $repository = new MemoryRepository();
        $subscriber = new CommitFirstMqttClient(
            config('mqtt.host'), config('mqtt.port'), 'np-in-'.bin2hex(random_bytes(6)),
            MqttClient::MQTT_3_1_1, $repository,
        );
        $publisher = new CommitFirstMqttClient(
            config('mqtt.host'), config('mqtt.port'), 'np-out-'.bin2hex(random_bytes(6)),
            MqttClient::MQTT_3_1_1,
        );
        $settings = (new ConnectionSettings())
            ->setConnectTimeout(5)->setSocketTimeout(5)->setKeepAliveInterval(30)
            ->setUsername(config('mqtt.username'))->setPassword(config('mqtt.password'));
        if (config('mqtt.tls')) {
            $settings->setUseTls(true)->setTlsVerifyPeer(true)->setTlsVerifyPeerName(true)
                ->setTlsCaFile(config('mqtt.ca_file'));
        }

        $db->beginTransaction();
        try {
            $device = Device::create(['hardware_id' => $hardwareId, 'name' => 'MQTT inbound test', 'status' => 'active']);
            $issued = now('UTC')->toImmutable();
            $commandPayload = [
                'message_id' => $messageId, 'name' => 'device.ping',
                'issued_at' => $issued->format('Y-m-d\TH:i:s.v\Z'),
                'expires_at' => $issued->addSeconds(60)->format('Y-m-d\TH:i:s.v\Z'),
                'data' => (object) [],
            ];
            $wire = json_encode($commandPayload, JSON_THROW_ON_ERROR);
            // Seed the inbound precondition; no command is sent to a device.
            $command = DeviceCommand::create([
                'message_id' => $messageId, 'device_id' => $device->id, 'name' => 'device.ping',
                'payload' => $commandPayload, 'wire_payload' => $wire, 'payload_hash' => hash('sha256', $wire),
                'status' => 'published', 'issued_at' => $issued, 'expires_at' => $issued->addSeconds(60),
                'published_at' => $issued, 'actor_type' => 'test', 'actor_id' => null,
            ]);
            $response = json_decode(file_get_contents(base_path('../contracts/mqtt/fixtures/valid/response.device.ping.completed.json')), true, 512, JSON_THROW_ON_ERROR);
            $response['message_id'] = $messageId;
            $response['boot_id'] = (string) Str::uuid();
            $response['occurred_at'] = $issued->format('Y-m-d\TH:i:s.v\Z');
            $raw = json_encode($response, JSON_THROW_ON_ERROR);
            $processor = app(IncomingMessageProcessor::class);
            $handled = 0;
            $subscriber->onDurableMessage(function (string $receivedTopic, string $payload) use ($processor, $topic, $raw, &$handled): void {
                self::assertSame($topic, $receivedTopic);
                self::assertSame($raw, $payload);
                $processor->handle($receivedTopic, $payload);
                $handled++;
            });

            $subscriber->connect($settings, true);
            $subscriber->subscribe($topic, null, 1);
            $this->pumpUntil($subscriber, fn () => $repository->countPendingOutgoingMessages() === 0);
            $subscriptions = $repository->getSubscriptionsMatchingTopic($topic);
            self::assertCount(1, $subscriptions, 'The broker must accept the exact test subscription.');
            self::assertSame(1, array_values($subscriptions)[0]->getQualityOfServiceLevel());
            self::assertSame('published', $command->fresh()->status);
            self::assertSame(0, $db->table('device_messages')->where('device_id', $device->id)->count());

            $publisher->connect($settings, true);
            for ($delivery = 1; $delivery <= 2; $delivery++) {
                $publisher->publish($topic, $raw, 1, false);
                $publisher->waitForPublishAcknowledgement(10);
                $this->pumpUntil($subscriber, function () use (&$handled, $delivery): bool {
                    return $handled >= $delivery;
                });

                $command->refresh();
                self::assertSame('completed', $command->status);
                self::assertNotNull($command->terminal_at);
                self::assertNull($command->error_code);
                self::assertSame(1, $db->table('device_messages')->where('device_id', $device->id)
                    ->where('message_id', $messageId)->where('message_stage', 'terminal')->where('status', 'completed')->count());
                self::assertSame(1, $db->table('realtime_updates')->where('device_id', $device->id)->count());
                self::assertSame(0, $db->table('mqtt_quarantine_messages')->where('hardware_id', $hardwareId)->count());
            }
        } finally {
            // Roll back even when connection, subscription, processing, or assertions fail.
            try {
                $db->rollBack(0);
            } finally {
                try {
                    if ($subscriber->isConnected()) {
                        $subscriber->disconnect();
                    }
                } finally {
                    if ($publisher->isConnected()) {
                        $publisher->disconnect();
                    }
                }
            }
        }

        self::assertSame(0, $db->transactionLevel());
        self::assertSame(0, $db->table('devices')->where('hardware_id', $hardwareId)->count());
        self::assertSame(0, $db->table('device_commands')->where('message_id', $messageId)->count());
        self::assertSame(0, $db->table('device_messages')->where('message_id', $messageId)->count());
        self::assertSame(0, $db->table('realtime_updates')->where('device_id', $device->id)->count());
    }

    private function pumpUntil(CommitFirstMqttClient $client, callable $condition): void
    {
        $started = microtime(true);
        $deadline = hrtime(true) + 10_000_000_000;
        while (!$condition()) {
            if (hrtime(true) >= $deadline) {
                self::fail('Timed out waiting for MQTT subscription or response processing.');
            }
            $client->loopOnce($started);
            usleep(10_000);
        }
    }
}
