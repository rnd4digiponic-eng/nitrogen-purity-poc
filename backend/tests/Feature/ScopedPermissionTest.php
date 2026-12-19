<?php

namespace Tests\Feature;

use App\Domain\Identity\User;
use App\Domain\Tenancy\Owner;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class ScopedPermissionTest extends TestCase
{
    use RefreshDatabase;

    public function test_technician_permission_for_owner_a_does_not_leak_into_owner_b():void
    {
        $this->seed();
        $a=Owner::create(['code'=>'a','name'=>'A','status'=>'active']);
        $b=Owner::create(['code'=>'b','name'=>'B','status'=>'active']);
        $user=User::create(['name'=>'Scoped','email'=>'scope@example.test','password'=>'testing-password','status'=>'active']);
        $user->owners()->attach([$a->id,$b->id]);
        foreach([['technician',$a->id],['viewer',$b->id]]as[$role,$owner]){
            DB::table('user_roles')->insert(['user_id'=>$user->id,'role_id'=>DB::table('roles')->where('name',$role)->value('id'),'owner_id'=>$owner]);
        }
        self::assertTrue($user->hasPermission('wifi.update',$a->id));
        self::assertFalse($user->hasPermission('wifi.update',$b->id));
        self::assertTrue($user->hasPermission('devices.view',$b->id));
        self::assertFalse($user->hasGlobalPermission('wifi.update'));
        $user->update(['status'=>'disabled']);
        self::assertFalse($user->hasPermission('devices.view',$a->id));
    }
}
