<?php
namespace App\Application;
use App\Domain\Firmware\FirmwareFile;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use InvalidArgumentException;
final class FirmwareFileService {
 public function store(UploadedFile$bin,array$manifest,string$environment,string$notes,string$actorId):FirmwareFile{
  $size=$bin->getSize();if($size<1||$size>config('firmware.max_size_bytes'))throw new InvalidArgumentException('Ukuran BIN melebihi OTA slot.');
  $sha=hash_file('sha256',$bin->getRealPath());
  foreach(['project','environment','version','size_bytes','flash_size_bytes','ota_slot_size_bytes','sha256']as$k)if(!array_key_exists($k,$manifest))throw new InvalidArgumentException("Manifest kehilangan {$k}.");
  foreach(['project','environment','version','sha256'] as $key) if(!is_string($manifest[$key])) throw new InvalidArgumentException('Tipe metadata manifest tidak valid.');
  foreach(['size_bytes','flash_size_bytes','ota_slot_size_bytes'] as $key) if(!is_int($manifest[$key])) throw new InvalidArgumentException('Ukuran manifest harus berupa bilangan bulat.');
  if((int)$manifest['size_bytes']!==$size||!hash_equals(strtolower((string)$manifest['sha256']),$sha))throw new InvalidArgumentException('BIN dan manifest tidak cocok.');
  if($manifest['project']!=='nitropurity'||!in_array($manifest['environment'],config('firmware.allowed_build_targets'),true))throw new InvalidArgumentException('Project atau build target manifest tidak dikenal.');
  if((int)$manifest['flash_size_bytes']!==0x400000||(int)$manifest['ota_slot_size_bytes']!==config('firmware.max_size_bytes'))throw new InvalidArgumentException('Manifest tidak dibuat untuk flash 4 MB dan OTA slot resmi.');
  if(!preg_match('/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$/',$manifest['version']))throw new InvalidArgumentException('Versi firmware tidak valid.');
  if(!in_array($environment,config('firmware.allowed_environments'),true))throw new InvalidArgumentException('Release environment firmware tidak valid.');
  $handle=fopen($bin->getRealPath(),'rb');$magic=$handle===false?false:fread($handle,1);if(is_resource($handle))fclose($handle);
  if($magic!=="\xE9")throw new InvalidArgumentException('File bukan ESP32 application image (magic byte 0xE9 tidak ditemukan).');
  $marker='NITROPURITY_IMAGE|nitropurity|'.$manifest['version'];
  $bytes=file_get_contents($bin->getRealPath());
  if($bytes===false||strpos($bytes,$marker)===false)throw new InvalidArgumentException('Identitas project/version internal pada BIN tidak cocok dengan manifest.');
  $id=(string)\Str::uuid();$filename="nitropurity_{$manifest['version']}_{$environment}.bin";$path=config('firmware.directory')."/{$id}/{$filename}";
  try{return DB::transaction(function()use($bin,$manifest,$environment,$notes,$actorId,$size,$sha,$id,$filename,$path){$stream=fopen($bin->getRealPath(),'rb');if($stream===false||!Storage::disk(config('firmware.disk'))->put($path,$stream))throw new \RuntimeException('Penyimpanan BIN gagal.');if(is_resource($stream))fclose($stream);return FirmwareFile::create(['id'=>$id,'project'=>'nitropurity','version'=>$manifest['version'],'environment'=>$environment,'filename'=>$filename,'storage_disk'=>config('firmware.disk'),'storage_path'=>$path,'size_bytes'=>$size,'sha256'=>$sha,'release_notes'=>$notes,'status'=>'draft','uploaded_by'=>$actorId]);});}catch(\Throwable$error){Storage::disk(config('firmware.disk'))->deleteDirectory(dirname($path));throw$error;}
 }
}
