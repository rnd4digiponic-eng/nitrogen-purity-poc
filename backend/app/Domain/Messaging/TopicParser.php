<?php
namespace App\Domain\Messaging;
use InvalidArgumentException;
final class TopicParser { public static function parse(string$topic):array{$parts=explode('/',$topic);if(count($parts)!==3||$parts[0]!==config('mqtt.namespace')||!preg_match(config('nitropurity.hardware_id_pattern'),$parts[1])||!in_array($parts[2],['response','event'],true))throw new InvalidArgumentException('Topik MQTT di luar kontrak.');return ['hardware_id'=>$parts[1],'kind'=>$parts[2]];} public static function command(string$hardwareId):string{if(!preg_match(config('nitropurity.hardware_id_pattern'),$hardwareId))throw new InvalidArgumentException('hardware_id tidak valid.');return config('mqtt.namespace').'/'.$hardwareId.'/command';} }
