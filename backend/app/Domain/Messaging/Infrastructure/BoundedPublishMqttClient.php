<?php

namespace App\Domain\Messaging\Infrastructure;

use PhpMqtt\Client\ConnectionSettings;
use RuntimeException;

/** A single publisher attempt. Consumer sessions retain their existing transport. */
class BoundedPublishMqttClient extends CommitFirstMqttClient
{
    private int $deadline;
    private ConnectionSettings $publishSettings;
    private string $phase = 'connect';

    public function beginAttempt(float $seconds = 15): void
    {
        $this->deadline = hrtime(true) + (int) ($seconds * 1_000_000_000);
    }

    public function phase(): string
    {
        return $this->phase;
    }

    private function remaining(): float
    {
        $seconds = ($this->deadline - hrtime(true)) / 1_000_000_000;
        if ($seconds <= 0) throw new RuntimeException('MQTT_PUBLISH_DEADLINE');
        return $seconds;
    }

    public function connect(?ConnectionSettings $settings = null, bool $useCleanSession = false): void
    {
        if (!isset($this->deadline)) $this->beginAttempt();
        $this->publishSettings = ($settings ?? new ConnectionSettings)
            ->setConnectTimeout(5)->setSocketTimeout(2)->setReconnectAutomatically(false)->useBlockingSocket(false);
        parent::connect($this->publishSettings, $useCleanSession);
        $this->remaining();
        $this->phase = 'publish';
    }

    protected function establishSocketConnection(): void
    {
        $this->phase = 'connect';
        $s = $this->publishSettings;
        // Use the same peer/CA checks as the configured transport. TLS negotiation
        // runs non-blocking so a silent endpoint cannot consume the worker timeout.
        $ssl = ['verify_peer'=>$s->shouldTlsVerifyPeer(), 'verify_peer_name'=>$s->shouldTlsVerifyPeerName(),
            'allow_self_signed'=>$s->isTlsSelfSignedAllowed(), 'peer_name'=>$this->getHost()];
        foreach (['cafile'=>$s->getTlsCertificateAuthorityFile(), 'capath'=>$s->getTlsCertificateAuthorityPath(),
            'local_cert'=>$s->getTlsClientCertificateFile(), 'local_pk'=>$s->getTlsClientCertificateKeyFile(),
            'passphrase'=>$s->getTlsClientCertificateKeyPassphrase(), 'alpn_protocols'=>$s->getTlsAlpn()] as $key=>$value) {
            if ($value !== null) $ssl[$key] = $value;
        }
        $host = $this->getHost();
        if (str_contains($host, ':') && !str_starts_with($host, '[')) $host = '['.$host.']';
        $this->socket = @stream_socket_client('tcp://'.$host.':'.$this->getPort(), $code, $message,
            min(5, $this->remaining()), STREAM_CLIENT_CONNECT, stream_context_create(['ssl'=>$ssl]));
        if ($this->socket === false) throw new RuntimeException('MQTT_CONNECT_FAILED');
        stream_set_blocking($this->socket, false);
        if ($s->shouldUseTls()) {
            $this->phase = 'tls';
            do {
                $this->remaining();
                $ready = @stream_socket_enable_crypto($this->socket, true, STREAM_CRYPTO_METHOD_TLS_CLIENT);
                if ($ready === false) throw new RuntimeException('MQTT_TLS_FAILED');
                if ($ready === 0) usleep(10000);
            } while ($ready === 0);
        }
        $this->remaining();
        $this->phase = 'handshake';
    }

    protected function readFromSocket(int $limit = self::SOCKET_READ_BUFFER_SIZE, bool $withoutBlocking = false): string
    {
        $buffer = '';
        do {
            $this->remaining();
            $chunk = parent::readFromSocket($limit - strlen($buffer), true);
            $buffer .= $chunk;
            if ($withoutBlocking || strlen($buffer) >= $limit) return $buffer;
            if ($chunk === '') usleep(10000);
        } while (true);
    }

    protected function writeToSocket(string $data, ?int $length = null): void
    {
        $this->remaining();
        parent::writeToSocket($data, $length);
        $this->remaining();
    }

    public function waitForPublishAcknowledgement(int $timeoutSeconds = 10): void
    {
        $this->phase = 'puback';
        parent::waitForPublishAcknowledgement($timeoutSeconds);
    }
}
