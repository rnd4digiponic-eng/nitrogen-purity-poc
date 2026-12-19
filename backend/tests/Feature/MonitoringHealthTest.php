<?php

namespace Tests\Feature;

use App\Domain\Identity\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class MonitoringHealthTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->seed();
    }

    public function test_api_and_page_read_the_same_configured_redis_queue(): void
    {
        config(['queue.default' => 'redis', 'queue.connections.redis.queue' => 'dashboard']);
        $connection = \Mockery::mock();
        $connection->shouldReceive('size')->twice()->with('dashboard')->andReturn(7);
        Queue::shouldReceive('connection')->twice()->with('redis')->andReturn($connection);

        $this->actingAs($this->admin());
        $this->getJson('/api/v1/system/health')->assertOk()->assertJsonPath('data.queue_depth', 7);
        $this->get('/monitoring')->assertOk()->assertViewHas('health', fn ($health) => $health['queue_depth'] === 7 && $health['queue_name'] === 'dashboard'
            && $health['queue_connection'] === 'redis');
        $this->assertDatabaseCount('jobs', 0);
        $this->assertDatabaseCount('device_commands', 0);
    }

    public function test_queue_failure_is_unavailable_not_zero_and_does_not_expose_exception(): void
    {
        config(['queue.default' => 'redis', 'queue.connections.redis.queue' => 'dashboard']);
        $connection = \Mockery::mock();
        $connection->shouldReceive('size')->twice()->with('dashboard')
            ->andThrow(new \RuntimeException('private-connection-diagnostic'));
        Queue::shouldReceive('connection')->twice()->with('redis')->andReturn($connection);

        $this->actingAs($this->admin());
        $this->getJson('/api/v1/system/health')->assertOk()
            ->assertJsonPath('data.queue_depth', null)->assertDontSee('private-connection-diagnostic');
        $this->get('/monitoring')->assertOk()->assertSee('Tidak tersedia')
            ->assertViewHas('health', fn ($health) => $health['queue_depth'] === null)
            ->assertDontSee('private-connection-diagnostic');
    }

    public function test_sync_driver_with_a_custom_connection_name_has_no_pending_queue(): void
    {
        config(['queue.default' => 'inline', 'queue.connections.inline' => ['driver' => 'sync']]);
        Queue::shouldReceive('connection')->never();

        $this->actingAs($this->admin())->getJson('/api/v1/system/health')
            ->assertOk()->assertJsonPath('data.queue_depth', 0);
    }

    public function test_database_queue_counts_only_the_configured_queue_without_consuming_jobs(): void
    {
        config(['queue.default' => 'database', 'queue.connections.database.queue' => 'dashboard']);
        foreach (['dashboard', 'other', 'other'] as $name) {
            DB::table('jobs')->insert([
                'queue' => $name, 'payload' => '{}', 'attempts' => 0,
                'reserved_at' => null, 'available_at' => time(), 'created_at' => time(),
            ]);
        }

        $this->actingAs($this->admin())->getJson('/api/v1/system/health')
            ->assertOk()->assertJsonPath('data.queue_depth', 1);
        $this->assertDatabaseCount('jobs', 3);
    }

    public function test_guest_and_user_without_audit_permission_cannot_read_system_health(): void
    {
        Queue::shouldReceive('connection')->never();
        $this->getJson('/api/v1/system/health')->assertUnauthorized();
        $user = User::create([
            'name' => 'No audit permission', 'email' => 'no-audit@example.test',
            'password' => 'test-only-password', 'status' => 'active', 'must_change_password' => false,
        ]);
        $this->actingAs($user)->getJson('/api/v1/system/health')->assertForbidden();
    }

    public function test_scheduler_health_is_shared_by_api_and_dashboard_and_does_not_dispatch_commands(): void
    {
        $this->actingAs($this->admin());
        $this->getJson('/api/v1/system/health')->assertOk()->assertJsonPath('data.scheduler.status', 'unavailable');
        $health = app(\App\Domain\Monitoring\SchedulerHealth::class);
        $health->tick();
        foreach (\App\Domain\Monitoring\SchedulerHealth::TASKS as $task) {
            $health->completed($task, true);
        }
        $this->getJson('/api/v1/system/health')->assertOk()->assertJsonPath('data.scheduler.status', 'healthy');
        $this->get('/monitoring')->assertOk()->assertSee('Scheduler')->assertSee('Batas waktu command')
            ->assertViewHas('health', fn ($value) => $value['scheduler']['status'] === 'healthy');
        $this->assertDatabaseCount('device_commands', 0);
    }

    private function admin(): User
    {
        $user = User::create([
            'name' => 'Monitoring test administrator', 'email' => 'monitoring@example.test',
            'password' => 'test-only-password', 'status' => 'active', 'must_change_password' => false,
        ]);
        DB::table('user_roles')->insert([
            'user_id' => $user->id,
            'role_id' => DB::table('roles')->where('name', 'superadmin')->value('id'),
            'owner_id' => null,
        ]);

        return $user;
    }
}
