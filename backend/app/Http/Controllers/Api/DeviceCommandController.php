<?php
namespace App\Http\Controllers\Api;
use App\Application\CreateDeviceCommandService;
use App\Application\CommandDataValidator;
use App\Application\DeviceAccessService;
use App\Domain\Fleet\Device;
use App\Domain\Messaging\DeviceCommand;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
class DeviceCommandController extends Controller {
 public function create(Request$r,Device$device,CreateDeviceCommandService$service,DeviceAccessService$access,CommandDataValidator$validator):JsonResponse{
  $name=(string)$r->route('name');
  $idempotencyKey=$r->header('Idempotency-Key');
  abort_if(!is_string($idempotencyKey)||$idempotencyKey===''||strlen($idempotencyKey)>128,422,'IDEMPOTENCY_KEY_REQUIRED');
  $validated=$r->validate(['data'=>['sometimes','array'],'ttl_seconds'=>['sometimes','integer','min:1','max:600']]);
  $data=$validated['data']??$r->except(['ttl_seconds','_token','_method']);
  if($name==='config.read'){$sections=$r->input('sections');$data=$sections===null?[]:['sections'=>(array)$sections];}
  if($name==='wifi.config.read')$data=['include_passwords'=>true];
  if($operation=$r->route('id'))$data[$name==='measurement.cancel'?'measurement_id':'stream_id']=$operation;
  if($slot=$r->route('slot'))$data['slot']=$slot;
  if($name==='config.update'&&collect($data['changes']??[])->contains(fn($change)=>str_starts_with((string)($change['path']??''),'pressure.'))){
   abort_unless($r->user()?->hasPermission('safety.configure',$device->current_owner_id),403,'API_PERMISSION_DENIED');
  }
  $data=$validator->validate($name,$data);
  if($name==='measurement.cancel'){
   $measurement=\App\Domain\Measurement\Measurement::query()->whereKey($data['measurement_id'])->where('device_id',$device->id)->first();
   abort_unless($measurement,404,'MEASUREMENT_NOT_FOUND');
   if(!in_array($measurement->status,['queued','accepted','active'],true))throw new ConflictHttpException('OPERATION_ALREADY_TERMINAL');
  }
  if($name==='sensor.stream.stop'){
   $stream=DeviceCommand::query()->whereKey($data['stream_id'])->where('device_id',$device->id)->where('name','sensor.stream.start')->first();
   abort_unless($stream,404,'STREAM_NOT_FOUND');
   if($stream->terminal())throw new ConflictHttpException('OPERATION_ALREADY_TERMINAL');
  }
  if($name==='config.update')$this->assertConfigRevisionAndPressureRelations($device,$data);
  $command=$service->create($device,$name,$data,'user',$r->user()?->id,$validated['ttl_seconds']??config('nitropurity.command_default_ttl_seconds'),$idempotencyKey);
  return response()->json(['data'=>$command,'meta'=>['server_time'=>now('UTC')->toISOString(),'request_id'=>$r->attributes->get('request_id'),'status_url'=>url('/api/v1/commands/'.$command->message_id)]],202);
 }
 public function show(Request$r,string$messageId,DeviceAccessService$access):JsonResponse{$c=DeviceCommand::query()->with('device')->findOrFail($messageId);abort_unless($access->allows($r->user(),$c->device,'devices.view'),404);return response()->json(['data'=>$c,'meta'=>['server_time'=>now('UTC')->toISOString(),'request_id'=>$r->attributes->get('request_id')]]);}
 private function assertConfigRevisionAndPressureRelations(Device$device,array$data):void{
  $record=DB::table('device_configs')->where('device_id',$device->id)->first();
  if($record!==null&&(int)$record->revision!==(int)$data['expected_revision'])throw new ConflictHttpException('CONFIG_REVISION_CONFLICT');
  $effective=$record?json_decode($record->config,true,64,JSON_THROW_ON_ERROR):[];
  foreach($data['changes']as$change)data_set($effective,$change['path'],$change['value']);
  $clear=data_get($effective,'pressure.clear_mbar');$warning=data_get($effective,'pressure.warning_mbar');$trip=data_get($effective,'pressure.trip_mbar');
  if($clear!==null&&$warning!==null&&$trip!==null&&!($clear<$warning&&$warning<$trip))throw \Illuminate\Validation\ValidationException::withMessages(['data.changes'=>['Relasi pressure efektif wajib clear_mbar < warning_mbar < trip_mbar.']]);
 }
}
