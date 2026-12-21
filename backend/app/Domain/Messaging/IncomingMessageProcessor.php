<?php
namespace App\Domain\Messaging;
use App\Domain\Fleet\Device;
use App\Domain\Fleet\DeviceStateProjection;
use App\Domain\Measurement\Measurement;
use App\Domain\Monitoring\DeviceAlarm;
use App\Application\RealtimeUpdatePublisher;
use App\Jobs\RequestDeviceSnapshot;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Str;
use Carbon\CarbonImmutable;
use InvalidArgumentException;
final class IncomingMessageProcessor {
 public function __construct(private readonly MqttPayloadValidator $schemas,private readonly RealtimeUpdatePublisher $realtime){}
 private function canonicalRaw(string $raw): string
 {
  $normalize=function($value)use(&$normalize){
   if(is_object($value)){$properties=get_object_vars($value);ksort($properties,SORT_STRING);foreach($properties as$key=>$item)$properties[$key]=$normalize($item);return(object)$properties;}
   if(is_array($value))return array_map($normalize,$value);
   return$value;
  };
  return json_encode($normalize(json_decode($raw,false,64,JSON_THROW_ON_ERROR)),JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
 }
 public function handle(string$topic,string$raw):void{
  try{$route=TopicParser::parse($topic);}catch(\Throwable$e){$this->quarantine($topic,$raw,'INVALID_TOPIC');throw$e;}
  if(strlen($raw)>config('nitropurity.mqtt_payload_max_bytes')){$this->quarantine($topic,$raw,'PAYLOAD_TOO_LARGE',$route['hardware_id']);throw new InvalidArgumentException('PAYLOAD_TOO_LARGE');}
  try{
   $payload=json_decode($raw,true,64,JSON_THROW_ON_ERROR);$this->validateEnvelope($payload,$route['kind']);
   // Unknown events remain storable for forward compatibility. Every known
   // event and every response must satisfy its complete data schema.
   if($route['kind']==='response'||in_array($payload['name'],config('nitropurity.event_names'),true))
    $this->schemas->assertValid($route['kind'],$payload['name'],$raw);
  }catch(\Throwable$e){$this->quarantine($topic,$raw,'INVALID_PAYLOAD',$route['hardware_id']);throw new InvalidArgumentException('INVALID_PAYLOAD',0,$e);}
  $device=Device::query()->where('hardware_id',$route['hardware_id'])->first();
  if(!$device){$this->quarantine($topic,$raw,'UNKNOWN_HARDWARE_ID',$route['hardware_id']);throw new InvalidArgumentException('UNKNOWN_HARDWARE_ID');}
  try{$stored=DB::transaction(function()use($device,$payload,$raw,$route){
   $locked=Device::query()->lockForUpdate()->findOrFail($device->id);
   $stored=$route['kind']==='response'?$this->response($locked,$payload,$raw):$this->event($locked,$payload,$raw);
   // Reception time is independent of sensor/FSM ordering, boot and device clock.
   // Valid retries also count as contact, without replaying their side effects.
   $state=DeviceStateProjection::query()->firstOrCreate(['device_id'=>$locked->id]);
   $state->forceFill(['last_seen_at'=>now('UTC')])->save();
   return $stored;
  }, 5);}catch(InvalidArgumentException$e){$this->quarantine($topic,$raw,$e->getMessage()==='MESSAGE_ID_CONFLICT'?'MESSAGE_ID_CONFLICT':'INVALID_PAYLOAD',$route['hardware_id']);throw$e;}
  if($stored){$device->refresh();$this->realtime->device($device,$route['kind'].'.'.$payload['name'],['message_id'=>$payload['message_id'],'name'=>$payload['name'],'status'=>$payload['status']??null,'data'=>$payload['data'],'occurred_at'=>$payload['occurred_at'],'received_at'=>now('UTC')->toISOString()]);if($route['kind']==='event'&&$payload['name']==='device.connection'&&($payload['data']['status']??null)==='online')RequestDeviceSnapshot::dispatch($device->id,$payload['boot_id']);}
 }
 private function validateEnvelope(array$p,string$kind):void{
  $required=$kind==='response'?['message_id','name','status','occurred_at','time_valid','uptime_ms','boot_id','data','error']:['message_id','name','occurred_at','time_valid','uptime_ms','boot_id','sequence','connection_seq','data'];
  if(array_diff($required,array_keys($p))||array_diff(array_keys($p),$required))throw new InvalidArgumentException('Root key envelope tidak sesuai kontrak.');
  $uuid=config('nitropurity.uuid_v4_pattern');
  if(!is_string($p['message_id'])||!preg_match($uuid,$p['message_id'])||!is_string($p['boot_id'])||!preg_match($uuid,$p['boot_id'])||!is_string($p['name'])||$p['name']===''||strlen($p['name'])>63||!is_array($p['data'])||!is_bool($p['time_valid'])||!is_int($p['uptime_ms'])||$p['uptime_ms']<0||$p['uptime_ms']>4294967295)throw new InvalidArgumentException('Tipe envelope tidak valid.');
  if($p['occurred_at']!==null&&(!is_string($p['occurred_at'])||strtotime($p['occurred_at'])===false))throw new InvalidArgumentException('occurred_at tidak valid.');
  if($p['time_valid']!==($p['occurred_at']!==null))throw new InvalidArgumentException('time_valid dan occurred_at tidak konsisten.');
  if($kind==='response'){
   if(!in_array($p['name'],config('nitropurity.command_names'),true)||!in_array($p['status'],['accepted','completed','rejected','failed'],true))throw new InvalidArgumentException('Response name/status tidak valid.');
   $failed=in_array($p['status'],['rejected','failed'],true);
   if($failed&&!is_array($p['error']))throw new InvalidArgumentException('Response gagal wajib membawa object error.');
   if(!$failed&&$p['error']!==null)throw new InvalidArgumentException('Response sukses wajib membawa error=null.');
  }else{
   if(!is_int($p['sequence'])||$p['sequence']<0||!is_int($p['connection_seq'])||$p['connection_seq']<1)throw new InvalidArgumentException('Event ordering tidak valid.');
   $lwt=$p['name']==='device.connection'&&($p['data']['status']??null)==='offline'&&($p['data']['reason']??null)==='mqtt_lwt';if(($p['sequence']===0)!==$lwt)throw new InvalidArgumentException('sequence=0 hanya sah untuk LWT offline.');
  }
 }
 private function persist(Device$d,array$p,string$raw,string$kind,string$stage):bool{$hash=hash('sha256',$this->canonicalRaw($raw));$existing=DeviceMessage::query()->where(['device_id'=>$d->id,'topic_kind'=>$kind,'message_id'=>$p['message_id'],'message_stage'=>$stage])->lockForUpdate()->first();if($existing){if(!hash_equals($existing->payload_hash,$hash))throw new InvalidArgumentException('MESSAGE_ID_CONFLICT');return false;}DeviceMessage::create(['device_id'=>$d->id,'message_id'=>$p['message_id'],'topic_kind'=>$kind,'message_stage'=>$stage,'name'=>$p['name'],'status'=>$p['status']??null,'payload'=>$this->redact($p),'payload_hash'=>$hash,'occurred_at'=>$p['occurred_at']??null,'received_at'=>now('UTC'),'boot_id'=>$p['boot_id']??null,'sequence'=>$p['sequence']??null,'connection_seq'=>$p['connection_seq']??null]);return true;}
 private function response(Device$d,array$p,string$raw):bool{$stage=$p['status']==='accepted'?'accepted':'terminal';if(!$this->persist($d,$p,$raw,'response',$stage))return false;$command=DeviceCommand::query()->where('message_id',$p['message_id'])->where('device_id',$d->id)->lockForUpdate()->first();if(!$command)return true;if($p['name']!==$command->name)throw new InvalidArgumentException('MESSAGE_ID_CONFLICT');if($stage==='accepted'){if($command->terminal())return true;$command->forceFill(['status'=>'accepted','accepted_at'=>now('UTC')])->save();if(in_array($p['name'],config('nitropurity.exclusive_operation_names'),true))DeviceStateProjection::query()->where('device_id',$d->id)->update(['active_operation_id'=>$p['message_id']]);$this->projectResponse($d,$command,$p);return true;}$command->forceFill(['status'=>$p['status'],'terminal_at'=>now('UTC'),'error_code'=>Arr::get($p,'error.code'),'error_message'=>Arr::get($p,'error.message')])->save();DeviceStateProjection::query()->where('device_id',$d->id)->where('active_operation_id',$p['message_id'])->update(['active_operation_id'=>null]);if($p['name']==='measurement.start')$this->projectMeasurement($d,$p);$this->projectResponse($d,$command,$p);return true;}
 private function projectMeasurement(Device$d,array$p):void{$x=$p['data'];if(($p['status']==='completed'&&!isset($x['measurement_id']))||(isset($x['measurement_id'])&&$x['measurement_id']!==$p['message_id']))throw new InvalidArgumentException('MESSAGE_ID_CONFLICT');$measurement=Measurement::query()->firstOrNew(['id'=>$p['message_id']]);$new=!$measurement->exists;$pressureTrip=Arr::get($p,'error.code')==='PRESSURE_OVER_LIMIT'?['last_pressure_mbar'=>$x['last_pressure_mbar']??null,'trip_pressure_mbar'=>$x['trip_pressure_mbar']??null,'solenoid_open'=>$x['solenoid_open']??null,'occurred_at'=>$p['occurred_at']]:$measurement->pressure_trip_snapshot;$measurement->fill(['device_id'=>$measurement->device_id??$d->id,'owner_id'=>$measurement->owner_id??$d->current_owner_id,'outlet_id'=>$measurement->outlet_id??$d->current_outlet_id,'status'=>$p['status'],'trigger'=>$measurement->trigger??'remote','started_at'=>$x['started_at']??$measurement->started_at,'completed_at'=>$p['status']==='completed'?($p['occurred_at']??now('UTC')):null,'oxygen_raw_percent'=>$x['oxygen_raw_percent']??null,'calibration_factor'=>$x['calibration_factor']??null,'oxygen_calibrated_percent'=>$x['oxygen_calibrated_percent']??null,'other_gases_percent'=>$x['other_gases_percent']??null,'nitrogen_percent_calculated'=>$x['nitrogen_percent_calculated']??null,'pp_o2_mbar'=>$x['pp_o2_mbar']??null,'pressure_mbar'=>$x['pressure_mbar']??$x['last_pressure_mbar']??null,'temperature_celsius'=>$x['temperature_celsius']??null,'window_range_percent'=>$x['window_range_percent']??$x['last_window_range_percent']??null,'window_stddev_percent'=>$x['window_stddev_percent']??null,'window_slope_percent_per_s'=>$x['window_slope_percent_per_s']??null,'sample_count'=>$x['sample_count']??$measurement->sample_count??0,'quality'=>$x['quality']??null,'firmware_version'=>$d->firmware_version,'terminal_error_code'=>Arr::get($p,'error.code'),'terminal_error_message'=>Arr::get($p,'error.message'),'pressure_trip_snapshot'=>$pressureTrip]);if($new&&(!$measurement->owner_id||!$measurement->outlet_id))throw new InvalidArgumentException('DEVICE_ASSIGNMENT_REQUIRED');$measurement->save();}
 private function projectResponse(Device$d,DeviceCommand$command,array$p):void
 {
  $x=$p['data'];$completed=$p['status']==='completed';
  // Query updates bypass model datetime casts. Bind a UTC date object so
  // MySQL receives SQL datetime syntax rather than the MQTT ISO timestamp.
  if($p['name']==='measurement.start'&&$p['status']==='accepted')Measurement::query()->whereKey($p['message_id'])->whereIn('status',['queued','terminal_timeout'])->update(['status'=>'accepted','started_at'=>$p['occurred_at']!==null?CarbonImmutable::parse($p['occurred_at'])->utc():now('UTC'),'updated_at'=>now('UTC')]);
  if($completed&&in_array($p['name'],['sensor.read','device.snapshot.read'],true)){
  // A delayed read may close its command, but must not replace a newer boot/read.
  $readingState=DeviceStateProjection::query()->where('device_id',$d->id)->first();
  $currentReadingBoot=$readingState?->boot_id===null||$readingState->boot_id===$p['boot_id'];
  $newerReading=DeviceMessage::query()->where('device_id',$d->id)->where('boot_id',$p['boot_id'])
   ->whereIn('name',['sensor.read','device.snapshot.read','sensor.stream.sample','measurement.sample'])
   ->where('message_id','!=',$p['message_id'])->where(function($q){$q->where('status','completed')->orWhere('topic_kind','event');})
   ->where('payload->uptime_ms','>',$p['uptime_ms'])->where(fn($q)=>$q->where('name','!=','device.snapshot.read')->orWhereNotNull('payload->data->sensor'))->exists();
  if($p['name']==='sensor.read'&&$completed&&$currentReadingBoot&&!$newerReading){
   $state=DeviceStateProjection::query()->firstOrCreate(['device_id'=>$d->id],['id'=>(string)Str::uuid()]);
   $state->fill(['sensor'=>$x,'last_seen_at'=>now('UTC')])->save();
  }
  }else{$currentReadingBoot=true;$newerReading=false;}
  if($p['name']==='device.snapshot.read'&&$completed&&$currentReadingBoot&&!$newerReading){
   $state=DeviceStateProjection::query()->firstOrCreate(['device_id'=>$d->id],['id'=>(string)Str::uuid()]);
   $newerFsm=DeviceMessage::query()->where('device_id',$d->id)->where('boot_id',$p['boot_id'])->where('name','fsm.changed')->where('payload->uptime_ms','>',$p['uptime_ms'])->exists();
   $changes=['boot_id'=>$p['boot_id'],'online_status'=>Arr::get($x,'connectivity.mqtt_status')==='connected'?'online':$state->online_status,
    'sensor'=>$x['sensor']??$state->sensor,'active_wifi_slot'=>Arr::get($x,'connectivity.active_profile',$state->active_wifi_slot),
    'rssi_dbm'=>Arr::get($x,'connectivity.rssi_dbm',$state->rssi_dbm),'config_revision'=>Arr::get($x,'config.revision',$state->config_revision)];
   // Older snapshots cannot undo a newer FSM event or clear its active operation.
   if(!$newerFsm){$changes['fsm']=Arr::get($x,'fsm.state',$state->fsm);$changes['solenoid_open']=(bool)Arr::get($x,'fsm.solenoid_open',$state->solenoid_open);$changes['active_operation_id']=Arr::get($x,'fsm.active_operation_id',$state->active_operation_id);}
   $state->fill($changes)->save();
  }
  if($p['name']==='config.read'&&$completed){$revision=(int)($x['config_revision']??0);$config=Arr::except($x,['config_revision']);DB::table('device_configs')->updateOrInsert(['device_id'=>$d->id],['revision'=>$revision,'config'=>json_encode($config,JSON_THROW_ON_ERROR),'synced_at'=>now('UTC'),'hash'=>hash('sha256',json_encode($config,JSON_UNESCAPED_SLASHES|JSON_PRESERVE_ZERO_FRACTION|JSON_THROW_ON_ERROR))]);DeviceStateProjection::query()->where('device_id',$d->id)->update(['config_revision'=>$revision]);}
  if($p['name']==='config.update'&&$completed){$current=DB::table('device_configs')->where('device_id',$d->id)->first();$config=$current?json_decode($current->config,true):[];foreach($command->payload['data']['changes']??[]as$change)data_set($config,$change['path'],$change['value']);$revision=(int)($x['config_revision']??0);DB::table('device_configs')->updateOrInsert(['device_id'=>$d->id],['revision'=>$revision,'config'=>json_encode($config,JSON_THROW_ON_ERROR),'synced_at'=>now('UTC'),'hash'=>hash('sha256',json_encode($config,JSON_UNESCAPED_SLASHES|JSON_PRESERVE_ZERO_FRACTION|JSON_THROW_ON_ERROR))]);DeviceStateProjection::query()->where('device_id',$d->id)->update(['config_revision'=>$revision]);}
  if($p['name']==='wifi.config.read'&&$completed){foreach($x['profiles']??[]as$profile){$existing=DB::table('device_wifi_profiles')->where('device_id',$d->id)->where('slot',$profile['slot'])->first();$values=['enabled'=>(bool)$profile['enabled'],'ssid'=>Crypt::encryptString((string)$profile['ssid']),'revision'=>(int)$x['wifi_revision'],'verified_at'=>$profile['slot']===($x['active_slot']??null)?now('UTC'):null];if(array_key_exists('password',$profile))$values['password']=Crypt::encryptString((string)$profile['password']);elseif($existing)$values['password']=$existing->password;else$values['password']=Crypt::encryptString('');DB::table('device_wifi_profiles')->updateOrInsert(['device_id'=>$d->id,'slot'=>$profile['slot']],$values);}}
  if($p['name']==='wifi.config.update'&&$completed){$input=$command->payload['data'];$existing=DB::table('device_wifi_profiles')->where('device_id',$d->id)->where('slot',$input['slot'])->first();$values=['enabled'=>(bool)$input['enabled'],'revision'=>(int)($x['wifi_revision']??0),'verified_at'=>now('UTC')];if(array_key_exists('ssid',$input))$values['ssid']=Crypt::encryptString((string)$input['ssid']);elseif($existing)$values['ssid']=$existing->ssid;else$values['ssid']=Crypt::encryptString('');if(array_key_exists('password',$input))$values['password']=Crypt::encryptString((string)$input['password']);elseif($existing)$values['password']=$existing->password;else$values['password']=Crypt::encryptString('');DB::table('device_wifi_profiles')->updateOrInsert(['device_id'=>$d->id,'slot'=>$input['slot']],$values);}
  if(in_array($p['name'],['calibration.auto.start','calibration.manual.apply'],true)&&$completed){DB::table('calibrations')->updateOrInsert(['id'=>$p['message_id']],['device_id'=>$d->id,'method'=>$x['method'],'target_oxygen_percent'=>$x['target_oxygen_percent']??null,'raw_reference'=>$x['stable_raw_oxygen_percent']??null,'stability'=>json_encode(Arr::only($x,['window_range_percent','window_stddev_percent','window_slope_percent_per_s'])),'previous_factor'=>$x['previous_factor'],'new_factor'=>$x['new_factor'],'reason'=>Arr::get($command->payload,'data.reason'),'actor_id'=>$command->actor_type==='user'?$command->actor_id:null,'occurred_at'=>$p['occurred_at']!==null?CarbonImmutable::parse($p['occurred_at'])->utc():null,'received_at'=>now('UTC'),'firmware_version'=>$d->firmware_version]);}
  if($p['name']==='firmware.update'){$status=$p['status']==='accepted'?'accepted':$p['status'];DB::table('firmware_deployments')->where('command_id',$p['message_id'])->update(['status'=>$status,'progress'=>$completed?100:DB::raw('progress'),'error_code'=>Arr::get($p,'error.code'),'error_message'=>Arr::get($p,'error.message'),'updated_at'=>now('UTC')]);if($completed)$d->forceFill(['firmware_version'=>$x['version']??$x['target_version']??$d->firmware_version])->save();}
 }
 private function event(Device $d,array $p,string $raw):bool
 {
  if(!$this->persist($d,$p,$raw,'event','event'))return false;
  if(!in_array($p['name'],config('nitropurity.event_names'),true))return true;

  $state=DeviceStateProjection::query()->lockForUpdate()->firstOrCreate(
   ['device_id'=>$d->id],
   ['id'=>(string)Str::uuid()]
  );
  $bootId=(string)$p['boot_id'];
  $incomingConnection=(int)$p['connection_seq'];
  $incomingSequence=(int)$p['sequence'];
  $sameBoot=$state->boot_id===$bootId;

  // Wi-Fi/MQTT events can arrive before the new boot's online event. Their
  // presence alone does not make that boot stale. Compare persisted arrival
  // order against the current boot, without ordering UUIDs or device clocks.
  $currentBootFirstId=$state->boot_id!==null
   ?DeviceMessage::query()->where('device_id',$d->id)->where('boot_id',$state->boot_id)->min('id')
   :null;
  $knownOlderBoot=!$sameBoot&&$currentBootFirstId!==null&&DeviceMessage::query()
   ->where('device_id',$d->id)
   ->where('topic_kind','event')
   ->where('boot_id',$bootId)
   ->where('id','<',$currentBootFirstId)
   ->exists();
  $newBootSignal=($p['name']==='device.connection'&&($p['data']['status']??null)==='online')||$p['name']==='device.booted';
  $liveBootAllowed=$state->boot_id===null||$sameBoot||(!$knownOlderBoot&&$newBootSignal);
  $liveSequenceAllowed=$incomingSequence===0||!$sameBoot||$incomingSequence>$state->last_event_sequence;
  $connectionAllowed=$p['name']!=='device.connection'||!$sameBoot||$incomingConnection>=$state->connection_seq;

  if($liveBootAllowed&&$liveSequenceAllowed&&$connectionAllowed){
   $changes=['boot_id'=>$bootId,'last_seen_at'=>now('UTC')];
   $changes['connection_seq']=$sameBoot?max($state->connection_seq,$incomingConnection):$incomingConnection;
   if($incomingSequence>0)$changes['last_event_sequence']=$sameBoot?max($state->last_event_sequence,$incomingSequence):$incomingSequence;
   elseif(!$sameBoot)$changes['last_event_sequence']=0;
   if($p['name']==='device.connection')$changes['online_status']=$p['data']['status'];
   if($p['name']==='fsm.changed'){$changes['fsm']=$p['data']['to'];$changes['active_operation_id']=in_array($p['data']['to'],['idle','error'],true)?null:($p['data']['command_id']??$state->active_operation_id);}
   if(in_array($p['name'],['measurement.sample','sensor.stream.sample'],true))$changes['sensor']=$p['data'];
   if($p['name']==='wifi.connected'){$changes['active_wifi_slot']=$p['data']['slot'];$changes['rssi_dbm']=$p['data']['rssi_dbm'];}
   $state->fill($changes)->save();
   if($p['name']==='device.booted')$d->forceFill(['firmware_version'=>$p['data']['firmware_version']??$d->firmware_version])->save();
  }

  // Domain history remains idempotent even when an event is too old to
  // overwrite the live projection.
  if($p['name']==='alarm.raised')DeviceAlarm::updateOrCreate(
   ['alarm_id'=>$p['data']['alarm_id']],
   ['device_id'=>$d->id,'code'=>$p['data']['code'],'severity'=>$p['data']['severity'],'message'=>$p['data']['message']??null,'details'=>$p['data']['details']??[],'raised_at'=>$p['occurred_at']??now('UTC'),'latched'=>$p['data']['latched']??false]
  );
  if($p['name']==='alarm.cleared')DeviceAlarm::query()->where('alarm_id',$p['data']['alarm_id'])->where('device_id',$d->id)->update(['cleared_at'=>$p['occurred_at']!==null?CarbonImmutable::parse($p['occurred_at'])->utc():now('UTC'),'latched'=>false]);
  if($p['name']==='measurement.sample')$this->storeMeasurementSample($d,$p);
  if($p['name']==='firmware.update.progress')DB::table('firmware_deployments')->where('command_id',$p['data']['command_id'])->where('device_id',$d->id)->update(['status'=>'downloading','progress'=>(int)$p['data']['percent'],'updated_at'=>now('UTC')]);
  if($p['name']==='firmware.update.downloaded')DB::table('firmware_deployments')->where('command_id',$p['data']['command_id'])->where('device_id',$d->id)->update(['status'=>'downloaded','progress'=>100,'updated_at'=>now('UTC')]);
  return true;
 }

 private function storeMeasurementSample(Device $d,array $p):void
 {
  $x=$p['data'];
  // Strict V2.4 isolation: only attach samples to measurements initiated by
  // this backend for this device; never create orphan active measurements
  // from external commands whose terminal response this backend ignores.
  $measurement=Measurement::query()
   ->whereKey($x['measurement_id'])
   ->where('device_id',$d->id)
   ->first();
  if(!$measurement)return;
  DB::table('measurement_samples')->updateOrInsert(
   ['measurement_id'=>$measurement->id,'sample_index'=>(int)$x['sample_index']],
   // Query Builder bypasses datetime casts; bind UTC for SQL, preserving unknown device time.
   ['occurred_at'=>$p['occurred_at']!==null?CarbonImmutable::parse($p['occurred_at'])->utc():null,'oxygen_raw_percent'=>$x['oxygen_raw_percent'],'oxygen_calibrated_percent'=>$x['oxygen_calibrated_percent'],'pp_o2_mbar'=>$x['pp_o2_mbar'],'pressure_mbar'=>$x['pressure_mbar'],'temperature_celsius'=>$x['temperature_celsius'],'stable_now'=>$x['stable_now']]
  );
  // Late samples remain history; only responses own the terminal result.
  if(in_array($measurement->status,['queued','accepted','active'],true))$measurement->forceFill(['status'=>'active','sample_count'=>max((int)$measurement->sample_count,(int)$x['sample_index']+1)])->save();
 }
 private function redact(array$p):array{$walk=function(&$v,$k)use(&$walk){if(is_array($v)){foreach($v as$key=>&$x)$walk($x,$key);}elseif(in_array(strtolower((string)$k),['password','token','authorization','url'],true))$v='[REDACTED]';};$walk($p,'root');return$p;}
 private function quarantine(string$topic,string$raw,string$reason,?string$hardwareId=null):void{DB::table('mqtt_quarantine_messages')->insert(['topic'=>substr($topic,0,255),'hardware_id'=>$hardwareId,'reason'=>$reason,'payload_bytes'=>strlen($raw),'payload_hash'=>hash('sha256',$raw),'received_at'=>now('UTC')]);}
}
