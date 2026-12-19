<?php
namespace App\Http\Controllers\Api;
use App\Application\DeviceAccessService;
use App\Domain\Tenancy\Outlet;
use App\Domain\Tenancy\Owner;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Validation\Rule;
final class OwnerOutletController extends Controller {
 public function owners():JsonResponse{return response()->json(['data'=>Owner::query()->orderBy('name')->paginate(50)]);}
 public function storeOwner(Request$r):JsonResponse{$v=$r->validate(['code'=>['required','string','max:32','regex:/^[A-Za-z0-9_-]+$/','unique:owners,code'],'name'=>['required','string','max:120'],'status'=>['sometimes','in:active,inactive']]);return response()->json(['data'=>Owner::create($v)],201);}
 public function updateOwner(Request$r,Owner$owner):JsonResponse{$v=$r->validate(['code'=>['sometimes','string','max:32','regex:/^[A-Za-z0-9_-]+$/','unique:owners,code,'.$owner->id],'name'=>['sometimes','string','max:120'],'status'=>['sometimes','in:active,inactive']]);$owner->update($v);return response()->json(['data'=>$owner->fresh()]);}
 public function outlets(Request$r,Owner$owner,DeviceAccessService$access):JsonResponse{abort_unless($access->allowsOwner($r->user(),$owner->id,'outlets.manage'),404);return response()->json(['data'=>$owner->outlets()->orderBy('name')->paginate(50)]);}
 public function storeOutlet(Request$r,Owner$owner,DeviceAccessService$access):JsonResponse{abort_unless($access->allowsOwner($r->user(),$owner->id,'outlets.manage'),404);$v=$r->validate(['code'=>['required','string','max:32','regex:/^[A-Za-z0-9_-]+$/',Rule::unique('outlets','code')->where('owner_id',$owner->id)],'name'=>['required','string','max:120'],'address'=>['nullable','string','max:2000'],'timezone'=>['required','timezone:all'],'status'=>['sometimes','in:active,inactive']]);return response()->json(['data'=>$owner->outlets()->create($v)],201);}
 public function updateOutlet(Request$r,Owner$owner,Outlet$outlet,DeviceAccessService$access):JsonResponse{abort_unless($outlet->owner_id===$owner->id&&$access->allowsOwner($r->user(),$owner->id,'outlets.manage'),404);$v=$r->validate(['code'=>['sometimes','string','max:32','regex:/^[A-Za-z0-9_-]+$/',Rule::unique('outlets','code')->where('owner_id',$owner->id)->ignore($outlet->id)],'name'=>['sometimes','string','max:120'],'address'=>['nullable','string','max:2000'],'timezone'=>['sometimes','timezone:all'],'status'=>['sometimes','in:active,inactive']]);$outlet->update($v);return response()->json(['data'=>$outlet->fresh()]);}
}
