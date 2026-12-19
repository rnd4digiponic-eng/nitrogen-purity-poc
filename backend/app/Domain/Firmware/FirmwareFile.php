<?php
namespace App\Domain\Firmware;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
class FirmwareFile extends Model {use HasUuids;public function deployments(){return $this->hasMany(FirmwareDeployment::class,'firmware_id');} public function uploader(){return $this->belongsTo(\App\Domain\Identity\User::class,'uploaded_by');} protected$fillable=['project','version','environment','filename','storage_disk','storage_path','size_bytes','sha256','release_notes','status','uploaded_by'];}
