<?php

// Operator launcher: connects only after the same local target checks as the
// hardware checklist. Run preflight first; this is a long-running consumer.
require __DIR__.'/../vendor/autoload.php';

$hardwareId = $argv[1] ?? '';
$broker = $argv[2] ?? '';
$port = $argv[3] ?? '';
if (!preg_match('/^[0-9a-f]{12}$/D', $hardwareId) || $broker === ''
    || !ctype_digit($port) || (int) $port < 1 || (int) $port > 65535) {
    fwrite(STDERR, "Usage: php scripts/hardware-consumer.php HARDWARE_ID BROKER PORT\n");
    exit(2);
}

$app = require __DIR__.'/../bootstrap/app.php';
$kernel = $app->make(\Illuminate\Contracts\Console\Kernel::class);
$kernel->bootstrap();
if (!$app->environment('local') || $app->configurationIsCached()
    || config('database.default') !== 'mysql'
    || config('database.connections.mysql.database') !== 'nitropuritylocal'
    || config('mqtt.namespace') !== 'nitropurity'
    || config('mqtt.host') !== $broker || (int) config('mqtt.port') !== (int) $port) {
    fwrite(STDERR, "Berhenti: target/environment/database/broker tidak sesuai.\n");
    exit(1);
}

config([
    'mqtt.consume_topics' => ["nitropurity/$hardwareId/response", "nitropurity/$hardwareId/event"],
    'mqtt.consumer_client_id' => 'np-dashboard-hw-'.$hardwareId,
]);
echo "Consumer hardware $hardwareId\n";
$input = new \Symfony\Component\Console\Input\ArgvInput(['artisan', 'mqtt:consume', '--no-ansi', '--no-interaction']);
$output = new \Symfony\Component\Console\Output\ConsoleOutput(\Symfony\Component\Console\Output\OutputInterface::VERBOSITY_NORMAL, false);
$status = $kernel->handle($input, $output);
$kernel->terminate($input, $status);
exit($status);
