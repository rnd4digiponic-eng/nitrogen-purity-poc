<?php

// Bootstrap the real Artisan command with process-local test scope only.
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;
use Symfony\Component\Console\Input\ArrayInput;
use Symfony\Component\Console\Output\ConsoleOutput;

if (getenv('NITROPURITY_CONSUMER_RESTART_INTEGRATION') !== '1') {
    fwrite(STDERR, "Explicit consumer-restart test opt-in is required.\n");
    exit(1);
}

require dirname(__DIR__, 2).'/vendor/autoload.php';
$app = require dirname(__DIR__, 2).'/bootstrap/app.php';
$kernel = $app->make(Kernel::class);
$kernel->bootstrap();

try {
    $hardwareId = $argv[1] ?? '';
    $clientId = $argv[2] ?? '';
    if (!$app->environment('testing') || $app->configurationIsCached()
        || !preg_match('/^02[0-9a-f]{10}$/D', $hardwareId)
        || !preg_match('/^np-res-[0-9a-f]{16}$/D', $clientId)
        || !getenv('MQTT_HOST') || !getenv('MQTT_PORT')) {
        throw new RuntimeException('Invalid isolated consumer context.');
    }
    $db = DB::connection();
    if ($db->getDriverName() !== 'mysql' || $db->getConfig('host') !== '127.0.0.1') {
        throw new RuntimeException('Local MySQL is required.');
    }
    $identity = $db->selectOne('SELECT DATABASE() AS db_name, CURRENT_USER() AS db_user');
    if ($identity->db_name !== 'nitropuritytest' || $identity->db_user !== 'np_test@127.0.0.1'
        || $db->transactionLevel() !== 0) {
        throw new RuntimeException('Unexpected database context.');
    }

    config([
        'mqtt.namespace' => 'nitropurity',
        'mqtt.consume_topics' => ["nitropurity/{$hardwareId}/response"],
        'mqtt.consumer_client_id' => $clientId,
        'cache.default' => 'array',
    ]);
} catch (Throwable $error) {
    fwrite(STDERR, 'Consumer scope validation failed: '.$error::class."\n");
    exit(1);
}

// No transport or processor mocks: resolve MqttConsumeCommand through Laravel.
$input = new ArrayInput(['command' => 'mqtt:consume', '--no-interaction' => true]);
$status = $kernel->handle($input, new ConsoleOutput());
$kernel->terminate($input, $status);
exit($status);
