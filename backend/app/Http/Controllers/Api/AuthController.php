<?php
namespace App\Http\Controllers\Api;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
class AuthController extends Controller {
 public function login(Request$r):JsonResponse{$credentials=$r->validate(['email'=>['required','email'],'password'=>['required','string']]);if(!Auth::attempt([...$credentials,'status'=>'active']))return response()->json(['error'=>['code'=>'INVALID_CREDENTIALS','message'=>'Email atau password salah.']],422);$r->session()->regenerate();return response()->json(['data'=>$r->user()]);}
 public function logout(Request$r):JsonResponse{Auth::guard('web')->logout();$r->session()->invalidate();$r->session()->regenerateToken();return response()->json(['data'=>['logged_out'=>true]]);}
 public function me(Request$r):JsonResponse{return response()->json(['data'=>$r->user()]);}
 public function changePassword(Request$r):JsonResponse{$v=$r->validate(['current_password'=>['required','string'],'password'=>['required','string','min:12','max:128','confirmed']]);abort_unless(Hash::check($v['current_password'],$r->user()->password),422,'CURRENT_PASSWORD_INVALID');$r->user()->update(['password'=>$v['password'],'must_change_password'=>false]);$r->session()->regenerate();return response()->json(['data'=>['password_changed'=>true]]);}
}
