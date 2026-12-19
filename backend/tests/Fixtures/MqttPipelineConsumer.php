<?php

// A bounded test consumer, not a replacement for the long-running Artisan worker.
// It uses the application's MQTT client and inbound processor in another process.
use App\Domain\Messaging\IncomingMessageProcessor;
use App\Domain\Messaging\Infrastructure\CommitFirstMqttClient;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;
use PhpMqtt\Client\ConnectionSettings;
use PhpMqtt\Client\MqttClient;
use PhpMqtt\Client\Repositories\MemoryRepository;

if (getenv('NITROPURITY_PIPELINE_INTEGRATION') !== '1') {
    fwrite(STDERR, "This fixture requires an explicit pipeline-test opt-in.\n");
    exit(1);
}

require dirname(__DIR__, 2).'/vendor/autoload.php';
$app = require dirname(__DIR__, 2).'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
$client = null;
$exitCode = 0;

try {
    $hardwareId = $argv[1] ?? '';
    $messageId = $argv[2] ?? '';
    if (!$app->environment('testing') || $app->configurationIsCached()
        || !preg_match('/^02[0-9a-f]{10}$/D', $hardwareId)
        || !preg_match(config('nitropurity.uuid_v4_pattern'), $messageId)) {
        throw new RuntimeException('Invalid test context.');
    }
    $db = DB::connection();
    if ($db->getDriverName() !== 'mysql' || $db->getConfig('host') !== '127.0.0.1') {
        throw new RuntimeException('A local MySQL test connection is required.');
    }
    $identity = $db->selectOne('SELECT DATABASE() AS db_name, CURRENT_USER() AS db_user');
    if ($identity->db_name !== 'nitropuritytest' || $identity->db_user !== 'np_test@127.0.0.1'
        || $db->transactionLevel() !== 0) {
        throw new RuntimeException('Unexpected database or transaction.');
    }

    $repository = new MemoryRepository();
    $topic = "nitropurity/{$hardwareId}/response";
    $client = new CommitFirstMqttClient(
        config('mqtt.host'), config('mqtt.port'), 'np-cons-'.bin2hex(random_bytes(6)),
        MqttClient::MQTT_3_1_1, $repository,
    );
    $settings = (new ConnectionSettings())->setConnectTimeout(5)->setSocketTimeout(5)
        ->setKeepAliveInterval(30)->setUsername(config('mqtt.username'))->setPassword(config('mqtt.password'));
    if (config('mqtt.tls')) {
        $settings->setUseTls(true)->setTlsVerifyPeer(true)->setTlsVerifyPeerName(true)
            ->setTlsCaFile(config('mqtt.ca_file'));
    }
    $processed = false;
    $processor = $app->make(IncomingMessageProcessor::class);
    $client->onDurableMessage(function (string $receivedTopic, string $raw) use ($processor, $topic, $messageId, &$processed): void {
        $payload = json_decode($raw, true, 64, JSON_THROW_ON_ERROR);
        if ($receivedTopic !== $topic || ($payload['message_id'] ?? null) !== $messageId
            || ($payload['name'] ?? null) !== 'device.ping' || ($payload['status'] ?? null) !== 'completed') {
            throw new RuntimeException('Unexpected response on the isolated test topic.');
        }
        $processor->handle($receivedTopic, $raw);
        if (DB::transactionLevel() !== 0) {
            throw new RuntimeException('The processor left a transaction open.');
        }
        $processed = true;
    });

    $client->connect($settings, true);
    $client->subscribe($topic, null, 1);
    $started = microtime(true);
    $deadline = hrtime(true) + 60_000_000_000;
    $ready = false;
    while (!$processed) {
        if (hrtime(true) >= $deadline) {
            throw new RuntimeException('The test consumer timed out.');
        }
        $client->loopOnce($started);
        if (!$ready && $repository->countPendingOutgoingMessages() === 0) {
            $subscriptions = $repository->getSubscriptionsMatchingTopic($topic);
            if (count($subscriptions) !== 1 || array_values($subscriptions)[0]->getQualityOfServiceLevel() !== 1) {
                throw new RuntimeException('The test subscription was not granted at QoS 1.');
            }
            fwrite(STDOUT, "READY\n");
            fflush(STDOUT);
            $ready = true;
        }
        usleep(10_000);
    }
    // loopOnce has returned after the durable callback and its MQTT PUBACK.
    fwrite(STDOUT, "PROCESSED\n");
} catch (Throwable $error) {
    // Do not expose connection credentials or raw payloads in subprocess errors.
    fwrite(STDERR, 'Consumer fixture failed: '.$error::class."\n");
    $exitCode = 1;
} finally {
    if ($client?->isConnected()) {
        $client->disconnect();
    }
}
exit($exitCode);
