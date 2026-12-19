<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void {
        Schema::create('owners', function(Blueprint $t){$t->uuid('id')->primary();$t->string('code',32)->unique();$t->string('name',120);$t->string('status',16)->default('active')->index();$t->timestamps();});
        Schema::create('outlets', function(Blueprint $t){$t->uuid('id')->primary();$t->foreignUuid('owner_id')->constrained('owners');$t->string('code',32);$t->string('name',120);$t->text('address')->nullable();$t->string('timezone',64)->default('Asia/Jakarta');$t->string('status',16)->default('active');$t->timestamps();$t->unique(['owner_id','code']);});
        Schema::create('users', function(Blueprint $t){$t->uuid('id')->primary();$t->string('name');$t->string('email')->unique();$t->timestamp('email_verified_at')->nullable();$t->string('password');$t->string('status',16)->default('active')->index();$t->boolean('must_change_password')->default(false);$t->rememberToken();$t->timestamps();});
        Schema::create('password_reset_tokens', function(Blueprint $t){$t->string('email')->primary();$t->string('token');$t->timestamp('created_at')->nullable();});
        Schema::create('sessions', function(Blueprint $t){$t->string('id')->primary();$t->uuid('user_id')->nullable()->index();$t->string('ip_address',45)->nullable();$t->text('user_agent')->nullable();$t->longText('payload');$t->integer('last_activity')->index();});
        Schema::create('roles', function(Blueprint $t){$t->id();$t->string('name',64);$t->enum('scope_type',['global','owner']);$t->string('description')->nullable();$t->timestamps();$t->unique(['name','scope_type']);});
        Schema::create('permissions', function(Blueprint $t){$t->id();$t->string('key',96)->unique();$t->string('description');$t->string('menu_key',64)->nullable();$t->timestamps();});
        Schema::create('role_permissions', function(Blueprint $t){$t->foreignId('role_id')->constrained()->cascadeOnDelete();$t->foreignId('permission_id')->constrained()->cascadeOnDelete();$t->primary(['role_id','permission_id']);});
        Schema::create('user_roles', function(Blueprint $t){$t->foreignUuid('user_id')->constrained()->cascadeOnDelete();$t->foreignId('role_id')->constrained()->cascadeOnDelete();$t->foreignUuid('owner_id')->nullable()->constrained('owners')->cascadeOnDelete();$t->unique(['user_id','role_id','owner_id']);});
        Schema::create('user_owner_scopes', function(Blueprint $t){$t->foreignUuid('user_id')->constrained()->cascadeOnDelete();$t->foreignUuid('owner_id')->constrained()->cascadeOnDelete();$t->primary(['user_id','owner_id']);});
        Schema::create('api_clients', function(Blueprint $t){$t->uuid('id')->primary();$t->string('type',24)->default('pos');$t->string('name',120);$t->string('token_prefix',20)->index();$t->char('token_hash',64)->unique();$t->string('status',16)->default('active');$t->timestamp('expires_at')->nullable();$t->timestamp('last_used_at')->nullable();$t->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();$t->timestamps();$t->index(['status','expires_at']);});
        Schema::create('api_client_permissions', function(Blueprint $t){$t->foreignUuid('api_client_id')->constrained()->cascadeOnDelete();$t->foreignId('permission_id')->constrained()->cascadeOnDelete();$t->primary(['api_client_id','permission_id']);});
        Schema::create('api_client_outlet_scopes', function(Blueprint $t){$t->foreignUuid('api_client_id')->constrained()->cascadeOnDelete();$t->foreignUuid('owner_id')->constrained()->cascadeOnDelete();$t->foreignUuid('outlet_id')->constrained()->cascadeOnDelete();$t->primary(['api_client_id','outlet_id']);});
        Schema::create('audit_logs', function(Blueprint $t){$t->bigIncrements('id');$t->string('actor_type',32);$t->string('actor_id',64)->nullable();$t->uuid('owner_id')->nullable()->index();$t->uuid('device_id')->nullable()->index();$t->string('action',96);$t->string('entity_type',96);$t->string('entity_id',64)->nullable();$t->json('before')->nullable();$t->json('after')->nullable();$t->string('ip_address',45)->nullable();$t->text('user_agent')->nullable();$t->timestamp('created_at')->useCurrent();$t->index(['actor_type','actor_id','created_at']);$t->index(['entity_type','entity_id','created_at']);});
    }
    public function down(): void { foreach(['audit_logs','api_client_outlet_scopes','api_client_permissions','api_clients','user_owner_scopes','user_roles','role_permissions','permissions','roles','sessions','password_reset_tokens','users','outlets','owners'] as $table) Schema::dropIfExists($table); }
};
