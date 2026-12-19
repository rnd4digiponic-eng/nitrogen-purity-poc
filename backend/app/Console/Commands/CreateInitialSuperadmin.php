<?php

namespace App\Console\Commands;

use App\Application\AuditLogger;
use App\Domain\Identity\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use RuntimeException;

final class CreateInitialSuperadmin extends Command
{
    protected $signature = 'users:create-superadmin {email} {--name=Superadmin} {--password=}';
    protected $description = 'Membuat akun superadmin pertama secara eksplisit dan dapat diaudit.';

    public function handle(AuditLogger $audit): int
    {
        $password = (string) ($this->option('password') ?: $this->secret('Password awal (minimal 12 karakter)'));
        $input = ['email' => strtolower((string) $this->argument('email')), 'name' => (string) $this->option('name'), 'password' => $password];
        $validator = Validator::make($input, ['email' => ['required', 'email', 'max:255', 'unique:users,email'], 'name' => ['required', 'string', 'max:255'], 'password' => ['required', 'string', 'min:12', 'max:128']]);
        if ($validator->fails()) {
            foreach ($validator->errors()->all() as $error) {
                $this->error($error);
            }
            return self::FAILURE;
        }

        try {
            $user = DB::transaction(function () use ($input): User {
                $role = DB::table('roles')->where('name', 'superadmin')->where('scope_type', 'global')->first();
                if ($role === null) {
                    throw new RuntimeException('Jalankan db:seed terlebih dahulu; role superadmin belum tersedia.');
                }
                if (DB::table('user_roles')->where('role_id', $role->id)->whereNull('owner_id')->exists()) {
                    throw new RuntimeException('Superadmin awal sudah ada. Tambahkan admin berikutnya melalui dashboard yang terautentikasi.');
                }
                $user = User::create(['name' => $input['name'], 'email' => $input['email'], 'password' => $input['password'], 'status' => 'active', 'must_change_password' => true]);
                DB::table('user_roles')->insert(['user_id' => $user->id, 'role_id' => $role->id, 'owner_id' => null]);

                return $user;
            });
        } catch (RuntimeException $error) {
            $this->error($error->getMessage());
            return self::FAILURE;
        }

        $audit->write('user.initial_superadmin_created', 'user', $user->id, null, ['email' => $user->email, 'must_change_password' => true], null, 'console');
        $this->info("Superadmin {$user->email} dibuat dan wajib mengganti password pada login pertama.");

        return self::SUCCESS;
    }
}
