<?php
namespace App\Jobs;
use App\Domain\Messaging\Contracts\MqttTransport;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\TopicParser;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Cache;
use App\Application\ReconcileUnacceptedMeasurements;
class PublishDeviceCommand implements ShouldQueue {
 use Dispatchable,InteractsWithQueue,Queueable,SerializesModels;
 public int$tries=20;
 public int$timeout=30;
 public array$backoff=[1,5,15,30,60];
 public function __construct(public string$messageId){}
 public function retryUntil():\DateTimeInterface{return DeviceCommand::query()->find($this->messageId)?->expires_at??now('UTC');}
 public function handle(MqttTransport$mqtt):void{
  Cache::lock("publish-command:{$this->messageId}",45)->block(5,function()use($mqtt):void{
   $c=DeviceCommand::query()->with('device')->findOrFail($this->messageId);
   if($c->terminal()){app(ReconcileUnacceptedMeasurements::class)->sync($this->messageId);return;}
   if($c->published_at || $c->accepted_at || $c->status==='accepted')return;
   if(now('UTC')->greaterThanOrEqualTo($c->expires_at)){
    DeviceCommand::query()->whereKey($this->messageId)->whereIn('status',['queued','published'])->update(['status'=>'expired','error_code'=>'COMMAND_EXPIRED','error_message'=>'Acceptance window berakhir sebelum publish berhasil.']);
    app(ReconcileUnacceptedMeasurements::class)->sync($this->messageId);
    return;
   }
   $payload=$c->wire_payload;
   if(!hash_equals($c->payload_hash,hash('sha256',$payload)))throw new \RuntimeException('COMMAND_PAYLOAD_HASH_MISMATCH');
   $mqtt->publish(TopicParser::command($c->device->hardware_id),$payload,1,false);
   // The MQTT worker may already have accepted/completed this command before
   // the publisher receives PUBACK. Do not regress that newer lifecycle.
   DeviceCommand::query()->whereKey($c->message_id)->whereNull('published_at')->update(['published_at'=>now('UTC')]);
   DeviceCommand::query()->whereKey($c->message_id)->where('status','queued')->update(['status'=>'published']);
  });
 }
 public function failed(\Throwable$error):void{
  $now=now('UTC');
  // Laravel can reject an expired retryUntil before handle() gets to run.
  // Conditional updates preserve a response committed concurrently by the consumer.
  $pending=DeviceCommand::query()->whereKey($this->messageId)->whereIn('status',['queued','published']);
  (clone $pending)->where('expires_at','<=',$now)
   ->update(['status'=>'expired','error_code'=>'COMMAND_EXPIRED','error_message'=>'Acceptance window berakhir sebelum respons perangkat diterima.','updated_at'=>$now]);
  (clone $pending)->where('expires_at','>',$now)
   ->update(['status'=>'publish_failed','error_code'=>'MQTT_PUBLISH_FAILED','error_message'=>'Publish QoS 1 tidak memperoleh PUBACK sebelum retry berhenti.','updated_at'=>$now]);
  app(ReconcileUnacceptedMeasurements::class)->sync($this->messageId);
 }
}
