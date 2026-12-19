<?php
namespace App\Http\Controllers;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
class LoginController {
 public function form(){return view('auth.login');}
 public function login(Request$r){$v=$r->validate(['email'=>['required','email'],'password'=>['required']]);if(!Auth::attempt([...$v,'status'=>'active'],$r->boolean('remember')))return back()->withErrors(['email'=>'Email atau password salah.'])->onlyInput('email');$r->session()->regenerate();return $r->user()->must_change_password?redirect()->route('password.change.form'):redirect()->intended('/');}
 public function changePasswordForm(){return view('auth.change-password');}
 public function changePassword(Request$r){$v=$r->validate(['current_password'=>['required','string'],'password'=>['required','string','min:12','max:128','confirmed']]);if(!Hash::check($v['current_password'],$r->user()->password))return back()->withErrors(['current_password'=>'Password saat ini tidak sesuai.']);$r->user()->update(['password'=>$v['password'],'must_change_password'=>false]);$r->session()->regenerate();return redirect('/')->with('success','Password berhasil diganti.');}
 public function logout(Request$r){Auth::logout();$r->session()->invalidate();$r->session()->regenerateToken();return redirect('/login');}
}
