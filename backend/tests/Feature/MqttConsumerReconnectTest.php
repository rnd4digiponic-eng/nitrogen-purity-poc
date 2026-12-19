<?php

namespace Tests\Feature;

use App\Domain\Messaging\Infrastructure\CommitFirstMqttClient;
use App\Domain\Messaging\Infrastructure\PhpMqttTransport;
use Closure;
use Illuminate\Support\Facades\Cache;
use PhpMqtt\Client\ConnectionSettings;
use PhpMqtt\Client\Exceptions\ConnectingToBrokerFailedException;
use PhpMqtt\Client\Exceptions\DataTransferException;
use PhpMqtt\Client\Message;
use PhpMqtt\Client\MessageType;
use PhpMqtt\Client\MqttClient;
use ReflectionProperty;
use RuntimeException;
use Tests\TestCase;
use Throwable;

class ReconnectProbeClient extends CommitFirstMqttClient
{
    public array $subscriptions = [];
    public array $cleanSessions = [];
    public array $acks = [];
    public bool $closed = false;
    public ?Throwable $connectError = null;
    public bool $failDisconnect = false;
    public ?Closure $duringLoop = null;

    public function connect(?ConnectionSettings $settings = null, bool $useCleanSession = false): void
    {
        $this->cleanSessions[] = $useCleanSession;
        (new ReflectionProperty(MqttClient::class, 'settings'))->setValue($this, $settings);
        if ($this->connectError) throw $this->connectError;
        (new ReflectionProperty(MqttClient::class, 'connected'))->setValue($this, true);
    }

    public function subscribe(string $topic, ?callable $callback = null, int $qualityOfService = 0): void
    {
        $this->subscriptions[] = [$topic, $qualityOfService];
    }

    public function loop(bool $allowSleep = true, bool $exitWhenQueuesEmpty = false, ?int $queueWaitLimit = null): void
    {
        (new \ReflectionMethod(MqttClient::class, 'runLoopEventHandlers'))->invoke($this, 0.0);
        if ($this->duringLoop) ($this->duringLoop)($this);
    }

    public function expirePing(): void
    {
        // Exercise the real pinned client's PINGRESP timeout branch without a
        // real broker, waiting 60 seconds, or publishing any hardware commands.
        (new ReflectionProperty(MqttClient::class, 'pingResponseExpectedUntil'))->setValue($this, microtime(true) - 1);
        $this->handlePingTimeout();
    }

    public function receive(): void
    {
        $this->handleMessage((new Message(MessageType::PUBLISH(), 1))->setMessageId(42)
            ->setTopic('nitropurity/020000000001/response')->setContent('{}'));
    }

    protected function sendPublishAcknowledgement(int $messageId): void { $this->acks[] = $messageId; }
    public function disconnect(): void { if ($this->failDisconnect) throw new DataTransferException(65, 'shutdown socket lost'); $this->closeTransport(); }
    public function closeTransport(): void { $this->closed = true; parent::closeTransport(); }
}

class ReconnectProbeTransport extends PhpMqttTransport
{
    public array $clients = [];
    public array $ids = [];
    public array $waits = [];
    public array $healthDuringWait = [];

    protected function client(string $id): CommitFirstMqttClient
    {
        $this->ids[] = $id;
        return array_shift($this->clients) ?? throw new RuntimeException('Unexpected reconnect');
    }

    protected function waitBeforeReconnect(int $seconds): void
    {
        $this->waits[] = $seconds;
        $this->healthDuringWait[] = Cache::get('health:mqtt-worker');
    }
}

final class MqttConsumerReconnectTest extends TestCase
{
    private function transport(array $clients): ReconnectProbeTransport
    {
        config(['cache.default' => 'array', 'mqtt.consumer_client_id' => 'test-persistent-consumer',
            'mqtt.consume_topics' => ['nitropurity/020000000001/response', 'nitropurity/020000000001/event']]);
        $transport = new ReconnectProbeTransport;
        $transport->clients = $clients;
        return $transport;
    }

    private function client(): ReconnectProbeClient
    {
        return new ReconnectProbeClient('localhost', 1883, 'test-persistent-consumer');
    }

    public function test_ping_timeout_recovers_with_same_session_and_resubscribes(): void
    {
        $first = $this->client(); $second = $this->client();
        $first->duringLoop = function ($client) { self::assertTrue(Cache::get('health:mqtt-worker')['connected']); $client->expirePing(); };
        $second->duringLoop = function ($client) { self::assertTrue(Cache::get('health:mqtt-worker')['connected']); $client->receive(); };
        $transport = $this->transport([$first, $second]);
        $committed = false;
        $transport->consume(function () use (&$committed, $second) { self::assertSame([], $second->acks); $committed = true; });
        self::assertTrue($committed);
        self::assertSame([42], $second->acks);
        self::assertSame(['test-persistent-consumer', 'test-persistent-consumer'], $transport->ids);
        self::assertSame([false], $first->cleanSessions); self::assertSame([false], $second->cleanSessions);
        self::assertSame([['nitropurity/020000000001/response', 1], ['nitropurity/020000000001/event', 1]], $second->subscriptions);
        self::assertSame([1], $transport->waits);
        self::assertFalse($transport->healthDuringWait[0]['connected']);
        self::assertTrue($first->closed); self::assertTrue($second->closed);
        self::assertFalse(Cache::get('health:mqtt-worker')['connected']);
    }

    public function test_initial_connection_failure_retries_with_capped_backoff(): void
    {
        $clients = [];
        for ($i = 0; $i < 7; $i++) {
            $c = $this->client();
            $c->connectError = new ConnectingToBrokerFailedException(ConnectingToBrokerFailedException::EXCEPTION_CONNECTION_SOCKET_ERROR, 'test');
            $clients[] = $c;
        }
        $clients[] = $this->client();
        $transport = $this->transport($clients);
        $transport->consume(fn () => null);
        self::assertSame([1, 2, 4, 8, 16, 30, 30], $transport->waits);
        foreach ($clients as $c) self::assertTrue($c->closed);
    }

    public function test_invalid_credentials_fail_without_retry(): void
    {
        $client = $this->client();
        $error = new ConnectingToBrokerFailedException(ConnectingToBrokerFailedException::EXCEPTION_CONNECTION_INVALID_CREDENTIALS, 'test');
        $client->connectError = $error;
        $transport = $this->transport([$client]);
        try { $transport->consume(fn () => null); self::fail('Expected authentication failure'); }
        catch (ConnectingToBrokerFailedException $actual) { self::assertSame($error, $actual); }
        self::assertSame([], $transport->waits); self::assertTrue($client->closed);
    }

    public function test_handler_failure_is_not_retried_or_acknowledged_even_if_network_exception(): void
    {
        foreach ([new RuntimeException('DB unavailable'), new DataTransferException(66, 'handler-side network error')] as $error) {
            $client = $this->client(); $client->duringLoop = fn ($c) => $c->receive();
            $transport = $this->transport([$client]);
            try { $transport->consume(function () use ($error) { throw $error; }); self::fail('Expected handler failure'); }
            catch (Throwable $actual) { self::assertSame($error, $actual); }
            self::assertSame([], $client->acks); self::assertSame([], $transport->waits);
            self::assertTrue($client->closed); self::assertFalse(Cache::get('health:mqtt-worker')['connected']);
        }
    }

    public function test_intentional_loop_return_does_not_start_another_connection(): void
    {
        $client = $this->client(); $client->failDisconnect = true; $transport = $this->transport([$client]);
        $transport->consume(fn () => null);
        self::assertCount(1, $transport->ids); self::assertSame([], $transport->waits);
        self::assertTrue($client->closed);
    }
}
