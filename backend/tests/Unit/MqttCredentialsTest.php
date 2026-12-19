<?php

namespace Tests\Unit;

use App\Domain\Messaging\Infrastructure\PhpMqttTransport;
use Illuminate\Support\Env;
use PhpMqtt\Client\ConnectionSettings;
use PhpMqtt\Client\Exceptions\ConfigurationInvalidException;
use PhpMqtt\Client\MqttClient;
use PHPUnit\Framework\Attributes\DataProvider;
use ReflectionMethod;
use Tests\TestCase;

class CredentialValidationClient extends MqttClient
{
    public function validateSettings(ConnectionSettings $settings): void
    {
        $this->ensureConnectionSettingsAreValid($settings);
    }
}

class MqttCredentialsTest extends TestCase
{
    public static function credentials(): array
    {
        return [
            'absent credentials' => [null, null, null, null, true],
            'empty anonymous credentials' => ['', '', null, null, true],
            'named user with empty password' => ['test-user', '', 'test-user', '', true],
            'zero is a credential, not empty' => ['0', '0', '0', '0', true],
            'preserve credential spaces' => [' test-user ', ' test-password ', ' test-user ', ' test-password ', true],
            'whitespace username stays invalid' => ['   ', '', '   ', '', false],
        ];
    }

    #[DataProvider('credentials')]
    public function test_credentials_reach_transport_and_library_validation_without_network(
        ?string $username,
        ?string $password,
        ?string $expectedUsername,
        ?string $expectedPassword,
        bool $valid,
    ): void {
        $env = Env::getRepository();
        $original = [];
        foreach (['MQTT_USERNAME' => $username, 'MQTT_PASSWORD' => $password] as $key => $value) {
            $original[$key] = $env->get($key);
            $value === null ? $env->clear($key) : $env->set($key, $value);
        }

        try {
            config(['mqtt' => require config_path('mqtt.php')]);
        } finally {
            foreach ($original as $key => $value) {
                $value === null ? $env->clear($key) : $env->set($key, $value);
            }
        }

        // Both publish() and consume() use this settings builder.
        config(['mqtt.tls' => false, 'mqtt.ca_file' => null]);
        $settings = (new ReflectionMethod(PhpMqttTransport::class, 'settings'))
            ->invoke(new PhpMqttTransport);
        self::assertSame($expectedUsername, $settings->getUsername());
        self::assertSame($expectedPassword, $settings->getPassword());

        if (! $valid) {
            $this->expectException(ConfigurationInvalidException::class);
        }
        (new CredentialValidationClient('localhost', 1883, 'offline-credential-test'))
            ->validateSettings($settings);
    }
}
