<?php
namespace App\Console\Commands;
use App\Domain\Messaging\Contracts\MqttTransport;
use App\Domain\Messaging\IncomingMessageProcessor;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
class MqttConsumeCommand extends Command {protected$signature='mqtt:consume';protected$description='Consume response dan event Nitrogen Purity.';public function handle(MqttTransport$mqtt,IncomingMessageProcessor$processor):int{$this->info('MQTT consumer started');$mqtt->consume(function(string$topic,string$payload)use($processor){try{$processor->handle($topic,$payload);}catch(\InvalidArgumentException$e){Log::warning('mqtt_message_quarantined',['topic'=>$topic,'exception'=>$e::class,'message'=>$e->getMessage()]);}});return self::SUCCESS;}}
