<?php
namespace App\Domain\Messaging\Contracts;
interface MqttTransport { public function publish(string $topic,string $payload,int $qos=1,bool $retain=false):void; public function consume(callable $handler):void; }
