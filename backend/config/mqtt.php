<?php
$namespace = (string) env('MQTT_NAMESPACE', 'nitropurity');
// Empty .env values mean anonymous access. Preserve non-empty credentials verbatim.
$username = env('MQTT_USERNAME');
$password = env('MQTT_PASSWORD');
$username = $username === '' ? null : $username;
$password = $username === null && $password === '' ? null : $password;
return ['host' => env('MQTT_HOST', '127.0.0.1'), 'port' => (int) env('MQTT_PORT', 1883), 'username' => $username, 'password' => $password, 'tls' => filter_var(env('MQTT_TLS', false), FILTER_VALIDATE_BOOL), 'ca_file' => env('MQTT_CA_FILE'), 'consumer_client_id' => env('MQTT_CONSUMER_CLIENT_ID', 'nitropurity-worker-v1'), 'publisher_client_prefix' => env('MQTT_PUBLISHER_CLIENT_PREFIX', 'nitropurity-api'), 'namespace' => $namespace, 'keep_alive' => 30, 'command_qos' => 1, 'consume_topics' => ["{$namespace}/+/response", "{$namespace}/+/event"]];
