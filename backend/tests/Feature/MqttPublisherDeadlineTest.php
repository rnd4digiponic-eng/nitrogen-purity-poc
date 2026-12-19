<?php

namespace Tests\Feature;

use App\Domain\Messaging\Infrastructure\BoundedPublishMqttClient;
use App\Domain\Messaging\Infrastructure\PhpMqttTransport;
use Illuminate\Support\Facades\Log;
use PhpMqtt\Client\ConnectionSettings;
use RuntimeException;
use Tests\TestCase;

class PublisherProbe extends BoundedPublishMqttClient
{
    public bool $closed=false;
    public bool $fail=false;
    public bool $acknowledged=false;
    public array $sent=[];
    public function connect(?ConnectionSettings $settings=null, bool $useCleanSession=false): void
    {
        if ($this->fail) throw new RuntimeException('sensitive-test-exception');
    }
    public function publish(string $topic,string $message,int $qualityOfService=0,bool $retain=false): void { $this->sent=[$topic,$message,$qualityOfService,$retain]; }
    public function waitForPublishAcknowledgement(int $timeoutSeconds=10): void { $this->acknowledged=true; }
    public function closeTransport(): void { $this->closed=true; }
    public function disconnect(): void { throw new RuntimeException('DISCONNECT must not mask outcome'); }
}

class PublisherProbeTransport extends PhpMqttTransport
{
    public PublisherProbe $probe;
    protected function publisher(string $id): BoundedPublishMqttClient { return $this->probe; }
}

class MqttPublisherDeadlineTest extends TestCase
{
    public function test_success_keeps_wire_qos_retain_and_closes_socket_after_puback(): void
    {
        $transport=new PublisherProbeTransport;$transport->probe=new PublisherProbe('localhost',1883,'test');
        $transport->publish('isolated/topic','{"data":{}}',1,false);
        self::assertSame(['isolated/topic','{"data":{}}',1,false],$transport->probe->sent);
        self::assertTrue($transport->probe->acknowledged);self::assertTrue($transport->probe->closed);
    }

    public function test_connect_failure_closes_even_unconnected_socket_and_logs_only_safe_metadata(): void
    {
        Log::spy();$transport=new PublisherProbeTransport;$transport->probe=new PublisherProbe('localhost',1883,'test');$transport->probe->fail=true;
        try {$transport->publish('sensitive-topic','sensitive-payload');self::fail('Expected failure');}
        catch (RuntimeException $error) {self::assertStringContainsString('connect',$error->getMessage());}
        self::assertTrue($transport->probe->closed);self::assertFalse($transport->probe->acknowledged);
        Log::shouldHaveReceived('warning')->once()->with('mqtt_publish_attempt_failed',\Mockery::on(fn($data)=>
            array_keys($data)===['phase','elapsed_ms','exception'] && $data['phase']==='connect' && $data['exception']===RuntimeException::class));
    }
}
