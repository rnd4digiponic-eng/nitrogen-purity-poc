<?php
namespace App\Domain\Messaging\Infrastructure;
use App\Domain\Messaging\Contracts\MqttTransport;
use PhpMqtt\Client\ConnectionSettings;
use PhpMqtt\Client\MqttClient;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\Cache;
use RuntimeException;
use Illuminate\Support\Facades\Log;
use PhpMqtt\Client\Exceptions\ConnectingToBrokerFailedException;
use PhpMqtt\Client\Exceptions\DataTransferException;
use Throwable;
class PhpMqttTransport implements MqttTransport {
 protected function client(string$id):CommitFirstMqttClient{return new CommitFirstMqttClient(config('mqtt.host'),config('mqtt.port'),$id,MqttClient::MQTT_3_1_1);}
 private function settings():ConnectionSettings{$s=(new ConnectionSettings)->setKeepAliveInterval(config('mqtt.keep_alive'))->setUsername(config('mqtt.username'))->setPassword(config('mqtt.password'));if(config('mqtt.tls'))$s=$s->setUseTls(true)->setTlsVerifyPeer(true)->setTlsVerifyPeerName(true)->setTlsCaFile(config('mqtt.ca_file'));return $s;}
 protected function publisher(string $id): BoundedPublishMqttClient
 {
     return new BoundedPublishMqttClient(config('mqtt.host'), config('mqtt.port'), $id, MqttClient::MQTT_3_1_1);
 }
 public function publish(string $topic, string $payload, int $qos=1, bool $retain=false): void
 {
     $client=$this->publisher(config('mqtt.publisher_client_prefix').'-'.Str::lower(Str::random(12)));
     $started=hrtime(true);
     $client->beginAttempt(15);
     try {
         $client->connect($this->settings(), true);
         $client->publish($topic, $payload, $qos, $retain);
         if ($qos > 0) $client->waitForPublishAcknowledgement(10);
     } catch (Throwable $error) {
         // Never log topic, wire payload, broker address, credentials or exception messages.
         Log::warning('mqtt_publish_attempt_failed', ['phase'=>$client->phase(),
             'elapsed_ms'=>(int) ((hrtime(true)-$started)/1_000_000), 'exception'=>$error::class]);
         throw new RuntimeException('MQTT publish gagal pada tahap '.$client->phase().'.', 0, $error);
     } finally {
         // A failed DISCONNECT must not mask PUBACK success or the original failure.
         $client->closeTransport();
     }
 }
 public function consume(callable $handler): void
 {
     $retryDelay = 1;
     $lastLoopAt = null;
     while (true) {
         // A fresh client drops partial socket buffers. The broker-side session
         // survives because every attempt uses the SAME ID and cleanSession=false.
         $client = $this->client(config('mqtt.consumer_client_id'));
         $handlerFailed = false;
         $client->onDurableMessage(function (string $topic, string $payload) use ($handler, &$handlerFailed): void {
             try {
                 $handler($topic, $payload);
             } catch (Throwable $error) {
                 $handlerFailed = true;
                 throw $error;
             }
         });
         $lastHeartbeat = -10.0;
         $client->registerLoopEventHandler(function (MqttClient $mqtt, float $elapsed) use (&$lastHeartbeat, &$lastLoopAt, &$retryDelay): void {
             if ($elapsed >= 30.0) $retryDelay = 1;
             if ($elapsed - $lastHeartbeat >= 5.0 && $mqtt->isConnected()) {
                 $lastLoopAt = now('UTC')->toISOString();
                 Cache::put('health:mqtt-worker', ['connected' => true, 'last_loop_at' => $lastLoopAt], 15);
                 $lastHeartbeat = $elapsed;
             }
         });
         try {
             Cache::put('health:mqtt-worker', ['connected' => false, 'last_loop_at' => $lastLoopAt], 15);
             // Reconnect is owned here, not by socket read/write helpers. In
             // particular, never send an old PUBACK on a replacement connection.
             $client->connect($this->settings()->setReconnectAutomatically(false), false);
             foreach (config('mqtt.consume_topics') as $topic) $client->subscribe($topic, null, 1);
             $client->loop(true);
             try {
                 $client->disconnect();
             } catch (DataTransferException) {
                 // The loop was intentionally stopped; a failed DISCONNECT
                 // must not turn shutdown into a fresh connection attempt.
             }
             return; // An intentionally interrupted loop is not a retry request.
         } catch (DataTransferException | ConnectingToBrokerFailedException $error) {
             if ($handlerFailed || !$this->retryable($error)) throw $error;
             Log::warning('mqtt_consumer_reconnecting', [
                 'exception' => $error::class,
                 'code' => $error->getCode(),
                 'retry_in_seconds' => $retryDelay,
             ]);
         } finally {
             $client->closeTransport();
             Cache::put('health:mqtt-worker', ['connected' => false, 'last_loop_at' => $lastLoopAt], 15);
         }
         $this->waitBeforeReconnect($retryDelay);
         $retryDelay = min(30, $retryDelay * 2);
     }
 }

 private function retryable(Throwable $error): bool
 {
     return $error instanceof DataTransferException || in_array($error->getCode(), [
         ConnectingToBrokerFailedException::EXCEPTION_CONNECTION_FAILED,
         ConnectingToBrokerFailedException::EXCEPTION_CONNECTION_BROKER_UNAVAILABLE,
         ConnectingToBrokerFailedException::EXCEPTION_CONNECTION_SOCKET_ERROR,
     ], true);
 }

 protected function waitBeforeReconnect(int $seconds): void
 {
     sleep($seconds);
 }
}
