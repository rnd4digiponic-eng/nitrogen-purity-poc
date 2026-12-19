<?php

namespace Tests\Unit;

use App\Domain\Messaging\Infrastructure\BoundedPublishMqttClient;
use PhpMqtt\Client\ConnectionSettings;
use PhpMqtt\Client\MqttClient;
use PHPUnit\Framework\TestCase;
use RuntimeException;

class SocketPairPublisher extends BoundedPublishMqttClient
{
    public $localSocket;

    protected function establishSocketConnection(): void
    {
        $this->socket = $this->localSocket;
        stream_set_blocking($this->socket, false);
    }

    public function socketClosed(): bool { return !is_resource($this->localSocket); }
}

class BoundedPublishMqttClientTest extends TestCase
{
    private function pair(): array
    {
        if (!function_exists('stream_socket_pair')) $this->markTestSkipped('Socket pair required.');
        $pair=stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
        $client=new SocketPairPublisher('localhost',1883,'test-publisher',MqttClient::MQTT_3_1_1);
        $client->localSocket=$pair[0];
        return [$client,$pair[1]];
    }

    public function test_silent_handshake_stops_without_a_worker_alarm(): void
    {
        [$client,$peer]=$this->pair();
        $client->beginAttempt(.08); $started=hrtime(true);
        try {
            $client->connect(new ConnectionSettings,true);
            self::fail('Silent broker must time out.');
        } catch (RuntimeException $error) {
            self::assertSame('MQTT_PUBLISH_DEADLINE',$error->getMessage());
            self::assertLessThan(1,(hrtime(true)-$started)/1e9);
        } finally {$client->closeTransport(); fclose($peer);}
        self::assertTrue($client->socketClosed());
    }

    public function test_partial_connack_cannot_bypass_deadline(): void
    {
        [$client,$peer]=$this->pair();fwrite($peer,"\x20\x02");
        $client->beginAttempt(.08);
        try {$client->connect(new ConnectionSettings,true);self::fail('Partial handshake must time out.');}
        catch (RuntimeException $error) {self::assertSame('MQTT_PUBLISH_DEADLINE',$error->getMessage());}
        finally {$client->closeTransport();fclose($peer);}
    }

    public function test_missing_puback_consumes_remaining_budget_not_a_fresh_attempt(): void
    {
        [$client,$peer]=$this->pair();fwrite($peer,"\x20\x02\x00\x00");
        $client->beginAttempt(.15);$client->connect(new ConnectionSettings,true);
        $client->publish('test/isolated','fixture',1,false);
        try {$client->waitForPublishAcknowledgement(10);self::fail('Missing PUBACK must fail.');}
        catch (RuntimeException $error) {self::assertSame('MQTT_PUBLISH_DEADLINE',$error->getMessage());self::assertSame('puback',$client->phase());}
        finally {$client->closeTransport();fclose($peer);}
    }

    public function test_broker_ack_completes_and_closes_connection(): void
    {
        [$client,$peer]=$this->pair();fwrite($peer,"\x20\x02\x00\x00");
        $client->beginAttempt(1);$client->connect(new ConnectionSettings,true);
        // Read the actual packet identifier rather than assume the library starts at one.
        stream_set_blocking($peer,false);fread($peer,8192);
        $client->publish('test/isolated','fixture',1,false);
        $packet=fread($peer,8192);$topicLength=unpack('n',substr($packet,2,2))[1];
        $id=substr($packet,4+$topicLength,2);fwrite($peer,"\x40\x02".$id);
        $client->waitForPublishAcknowledgement();
        $client->closeTransport();fclose($peer);
        self::assertTrue($client->socketClosed());self::assertFalse($client->isConnected());
    }
}
