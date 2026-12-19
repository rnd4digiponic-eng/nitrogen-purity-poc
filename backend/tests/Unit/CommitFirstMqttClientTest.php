<?php

namespace Tests\Unit;

use App\Domain\Messaging\Infrastructure\CommitFirstMqttClient;
use PhpMqtt\Client\Message;
use PhpMqtt\Client\MessageType;
use PHPUnit\Framework\TestCase;
use RuntimeException;

class RecordingMqttClient extends CommitFirstMqttClient
{
    public array $steps=[];
    public function receive(Message $message):void { $this->handleMessage($message); }
    protected function sendPublishAcknowledgement(int $messageId):void { $this->steps[]='ack:'.$messageId; }
}

class CommitFirstMqttClientTest extends TestCase
{
    private function message(int $qos=1):Message
    {
        return (new Message(MessageType::PUBLISH(),$qos))->setMessageId(42)
            ->setTopic('nitropurity/a1b2c3d4e5f6/response')->setContent('{}');
    }
    public function test_ack_is_sent_after_transaction_callback_returns():void
    {
        $client=new RecordingMqttClient('localhost',1883,'test');
        $client->onDurableMessage(function()use($client){$client->steps[]='commit';});
        $client->receive($this->message());
        self::assertSame(['commit','ack:42'],$client->steps);
    }
    public function test_database_failure_propagates_without_acknowledgement():void
    {
        $client=new RecordingMqttClient('localhost',1883,'test');
        $client->onDurableMessage(function(){throw new RuntimeException('DB_UNAVAILABLE');});
        try{$client->receive($this->message());self::fail('Failure must propagate');}
        catch(RuntimeException $error){self::assertSame('DB_UNAVAILABLE',$error->getMessage());}
        self::assertSame([],$client->steps);
    }
    public function test_qos_zero_is_delivered_without_puback():void
    {
        $client=new RecordingMqttClient('localhost',1883,'test');
        $client->onDurableMessage(function()use($client){$client->steps[]='sample';});
        $client->receive($this->message(0));
        self::assertSame(['sample'],$client->steps);
    }
}
