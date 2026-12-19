<?php

namespace App\Http\Controllers\Api;

use App\Application\CreateDeviceCommandService;
use App\Application\DeviceAccessService;
use App\Application\FirmwareFileService;
use App\Domain\Firmware\FirmwareDeployment;
use App\Domain\Firmware\FirmwareFile;
use App\Domain\Fleet\Device;
use App\Domain\Messaging\DeviceCommand;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

class FirmwareController extends Controller
{
    public function index(): JsonResponse { return response()->json(['data'=>FirmwareFile::query()->latest()->paginate(50)]); }
    public function show(Request $request, FirmwareFile $firmware): JsonResponse {
        $firmware->loadCount('deployments')->load('uploader:id,name');
        $data=$firmware->only(['id','version','environment','status','size_bytes','sha256','release_notes','created_at','deployments_count']);
        $data['uploader']=$firmware->uploader?->name;
        $data['history']=DB::table('audit_logs')->leftJoin('users','users.id','=','audit_logs.actor_id')
            ->where('entity_type','firmware')->where('entity_id',$firmware->id)->orderByDesc('audit_logs.id')->limit(20)
            ->get(['action','before','after','audit_logs.created_at','users.name as actor'])->map(function($row){
                return ['action'=>$row->action,'before'=>json_decode($row->before??'null',true),'after'=>json_decode($row->after??'null',true),'created_at'=>$row->created_at,'actor'=>$row->actor??'Sistem'];
            });
        return response()->json(['data'=>$data]);
    }
    public function deployment(Request $request,FirmwareDeployment $deployment,DeviceAccessService $access): JsonResponse {
        $device=Device::findOrFail($deployment->device_id);
        abort_unless($access->allows($request->user(),$device,'firmware.view'),404);
        $deployment->load(['command','device.owner','device.outlet','initiator']);
        $data=$deployment->only(['id','command_id','from_version','target_version','progress','release_environment','created_at']);
        $data['status']=\App\Support\FirmwarePresentation::status($deployment);
        $data['label']=\App\Support\FirmwarePresentation::label($data['status']);
        $data['explanation']=\App\Support\FirmwarePresentation::explanation($deployment);
        $data['error_code']=$deployment->command?->error_code ?? $deployment->error_code;
        $data['terminal_at']=$deployment->command?->terminal_at;
        $data['device']=$deployment->device->name;
        $data['owner']=$deployment->device->owner?->name;
        $data['outlet']=$deployment->device->outlet?->name;
        $data['actor']=$deployment->initiator?->name;
        return response()->json(['data'=>$data]);
    }

    public function store(Request $request, FirmwareFileService $service): JsonResponse
    {
        $validated=$request->validate(['bin'=>['required','file','extensions:bin','max:1856','mimetypes:application/octet-stream'],'manifest'=>['required','file','extensions:json','max:64','mimetypes:application/json,text/plain'],'environment'=>['required','string','in:staging,production'],'release_notes'=>['required','string','max:10000']]);
        try {
            $manifest=json_decode($request->file('manifest')->get(),true,16,JSON_THROW_ON_ERROR);
            if (!is_array($manifest)) throw new \InvalidArgumentException('Manifest harus berupa objek JSON.');
            $file=$service->store($request->file('bin'),$manifest,$validated['environment'],$validated['release_notes'],$request->user()->id);
        } catch (\JsonException $error) { throw \Illuminate\Validation\ValidationException::withMessages(['manifest'=>'Manifest bukan JSON yang valid.']); }
        catch (\InvalidArgumentException $error) { throw \Illuminate\Validation\ValidationException::withMessages(['bin'=>$error->getMessage()]); }
        catch (\Illuminate\Database\UniqueConstraintViolationException $error) { throw new ConflictHttpException('FIRMWARE_ARTIFACT_EXISTS'); }
        return response()->json(['data'=>$file],201);
    }

    public function update(Request $request, FirmwareFile $firmware, \App\Application\FirmwareLibrary $library): JsonResponse
    {
        $values = $request->validate(['release_notes'=>['sometimes','string','max:10000'],'status'=>['sometimes','in:draft,released,archived'],'reason'=>['nullable','string','max:1000']]);
        return response()->json(['data'=>$library->update($firmware,$values,$request)]);
    }

    public function promote(Request $request, FirmwareFile $firmware, \App\Application\FirmwareLibrary $library): JsonResponse
    {
        $values = $request->validate(['reason'=>['required','string','max:1000']]);
        try { $file=$library->promote($firmware,$values['reason'],$request); }
        catch (\Illuminate\Database\UniqueConstraintViolationException $error) { throw new ConflictHttpException('FIRMWARE_PRODUCTION_EXISTS'); }
        return response()->json(['data'=>$file]);
    }

    public function destroy(Request $request, FirmwareFile $firmware, \App\Application\FirmwareLibrary $library): JsonResponse
    {
        return response()->json(['data'=>$library->destroy($firmware,$request)]);
    }

    public function download(FirmwareFile $firmware) { return Storage::disk($firmware->storage_disk)->download($firmware->storage_path,$firmware->filename); }

    public function review(Request $request, Device $device, DeviceAccessService $access): JsonResponse
    {
        abort_unless($access->allows($request->user(),$device,'firmware.deploy'),404);
        $values=$request->validate(['firmware_id'=>['required','uuid','exists:firmware_files,id']]);
        $file=FirmwareFile::findOrFail($values['firmware_id']);
        abort_unless($file->status==='released',409,'FIRMWARE_NOT_RELEASED');
        $device->load(['state','owner','outlet']);
        abort_unless($device->status==='active' && $device->state?->online_status==='online',409,'DEVICE_OFFLINE');
        abort_if($device->state?->fsm!=='idle' || $device->state?->active_operation_id || DeviceCommand::where('device_id',$device->id)->whereIn('name',config('nitropurity.exclusive_operation_names'))->whereIn('status',['queued','published','accepted'])->exists(),409,'DEVICE_BUSY');
        return response()->json(['data'=>[...$file->only(['id','version','environment','size_bytes','sha256']),
            'current_version'=>$device->firmware_version,'device'=>$device->name,'owner'=>$device->owner?->name,'outlet'=>$device->outlet?->name,
            'online'=>$device->state->online_status,'fsm'=>$device->state->fsm,
            'downgrade'=>$device->firmware_version!==null && version_compare($file->version,$device->firmware_version,'<')]]);
    }

    public function deploy(Request $request,Device $device,CreateDeviceCommandService $commands,DeviceAccessService $access):JsonResponse
    {
        abort_unless($access->allows($request->user(),$device,'firmware.deploy'),404);
        $key=$request->header('Idempotency-Key');abort_if(!is_string($key)||$key===''||strlen($key)>128,422,'IDEMPOTENCY_KEY_REQUIRED');
        $validated=$request->validate(['firmware_id'=>['required','uuid','exists:firmware_files,id'],'allow_downgrade'=>['required','boolean'],'reboot_delay_ms'=>['sometimes','integer','min:1000','max:30000']]);
        $existing=DeviceCommand::query()->where('device_id',$device->id)->where('actor_id',$request->user()->id)->where('idempotency_key',$key)->first();
        if($existing){
            $data=$existing->payload['data']??[];
            $same=$existing->name==='firmware.update'&&($data['firmware_id']??null)===$validated['firmware_id']&&(bool)($data['allow_downgrade']??false)===(bool)$validated['allow_downgrade']&&(int)($data['reboot_delay_ms']??3000)===(int)($validated['reboot_delay_ms']??3000);
            if(!$same)throw new ConflictHttpException('IDEMPOTENCY_KEY_CONFLICT');
            $existingDeployment=FirmwareDeployment::query()->where('command_id',$existing->message_id)->firstOrFail();
            return response()->json(['data'=>$existingDeployment,'meta'=>['status_url'=>url('/api/v1/firmware-deployments/'.$existingDeployment->id),'command_id'=>$existing->message_id]],202);
        }
        return DB::transaction(function () use ($request,$device,$commands,$validated,$key) {
        $firmware=FirmwareFile::query()->lockForUpdate()->findOrFail($validated['firmware_id']);abort_unless($firmware->status==='released',409,'FIRMWARE_NOT_RELEASED');
        if(!$validated['allow_downgrade']&&$device->firmware_version!==null&&version_compare($firmware->version,$device->firmware_version,'<'))throw new ConflictHttpException('FIRMWARE_DOWNGRADE_NOT_ALLOWED');
        $rawToken='np_fw_'.Str::random(64);$expiresAt=now('UTC')->addSeconds(config('firmware.download_ttl_seconds'));
        DB::table('firmware_download_tokens')->insert(['token_hash'=>hash('sha256',$rawToken),'firmware_id'=>$firmware->id,'device_id'=>$device->id,'expires_at'=>$expiresAt,'created_at'=>now('UTC')]);
        $url=route('firmware.device-download',['token'=>$rawToken],true);abort_unless(str_starts_with($url,'https://'),500,'OTA_SIGNED_URL_MUST_BE_HTTPS');
        try {
            $command=$commands->create($device,'firmware.update',['firmware_id'=>$firmware->id,'version'=>$firmware->version,'url'=>$url,'sha256'=>$firmware->sha256,'size_bytes'=>$firmware->size_bytes,'allow_downgrade'=>$validated['allow_downgrade'],'reboot_delay_ms'=>$validated['reboot_delay_ms']??3000],'user',$request->user()->id,120,$key);
        } catch (\Throwable $error) {
            DB::table('firmware_download_tokens')->where('token_hash',hash('sha256',$rawToken))->delete(); throw $error;
        }
        $deployment=FirmwareDeployment::firstOrCreate(['command_id'=>$command->message_id],['firmware_id'=>$firmware->id,'device_id'=>$device->id,'from_version'=>$device->firmware_version,'target_version'=>$firmware->version,'status'=>'created','initiated_by'=>$request->user()->id,'release_environment'=>$firmware->environment]);
        return response()->json(['data'=>$deployment,'meta'=>['status_url'=>url('/api/v1/firmware-deployments/'.$deployment->id),'command_id'=>$command->message_id]],202);
        });
    }

    public function deviceDownload(string $token)
    {
        abort_unless(str_starts_with($token,'np_fw_')&&strlen($token)<=96,404);
        $record=DB::table('firmware_download_tokens')->where('token_hash',hash('sha256',$token))->first();
        abort_unless($record&&now('UTC')->lessThan($record->expires_at),404);
        $firmware=FirmwareFile::query()->findOrFail($record->firmware_id);abort_unless($firmware->status==='released',404);
        DB::table('firmware_download_tokens')->where('token_hash',$record->token_hash)->update(['last_used_at'=>now('UTC')]);
        return Storage::disk($firmware->storage_disk)->download($firmware->storage_path,$firmware->filename,['Content-Type'=>'application/octet-stream','X-Firmware-SHA256'=>$firmware->sha256,'Cache-Control'=>'private, no-store']);
    }
}
