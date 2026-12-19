<?php

namespace App\Domain\Messaging\Infrastructure;

use Closure;
use PhpMqtt\Client\Message;
use PhpMqtt\Client\MessageType;
use PhpMqtt\Client\MqttClient;
use RuntimeException;

/**
 * The pinned php-mqtt client normally ACKs before calling subscribers and
 * catches callback exceptions. Neither is suitable for a durable DB worker.
 * This narrow adapter keeps QoS 1 unacknowledged until our transaction returns.
 */
class CommitFirstMqttClient extends MqttClient
{
    private ?Closure $durableHandler = null;

    public function onDurableMessage(callable $handler): void
    {
        $this->durableHandler = Closure::fromCallable($handler);
    }

    /** Close a broken connection without writing DISCONNECT or retrying an ACK. */
    public function closeTransport(): void
    {
        $this->closeSocket();
    }

    protected function handleMessage(Message $message): void
    {
        if ($this->durableHandler !== null && $message->getType()->equals(MessageType::PUBLISH())) {
            if (!in_array($message->getQualityOfService(), [0, 1], true)) {
                throw new RuntimeException('UNSUPPORTED_INCOMING_QOS');
            }
            ($this->durableHandler)($message->getTopic(), $message->getContent());
            // A DB/network exception propagates without PUBACK. The supervisor
            // restarts the persistent session and the broker redelivers it.
            if ($message->getQualityOfService() === 1) {
                $this->sendPublishAcknowledgement($message->getMessageId());
            }
            return;
        }
        parent::handleMessage($message);
    }

    public function waitForPublishAcknowledgement(int $timeoutSeconds = 10): void
    {
        $this->loop(true, true, $timeoutSeconds);
        if (!$this->allQueuesAreEmpty()) {
            throw new RuntimeException('MQTT_PUBACK_TIMEOUT');
        }
    }
}
