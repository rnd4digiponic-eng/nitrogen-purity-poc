<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('device_messages', function (Blueprint $table) {
            $table->index(['device_id','boot_id','name','id'], 'device_messages_dashboard_read');
        });
        Schema::table('device_commands', function (Blueprint $table) {
            $table->index(['device_id','name','created_at','message_id'], 'device_commands_dashboard_read');
            $table->index(['device_id','created_at','message_id'], 'device_commands_dashboard_recent');
        });
    }

    public function down(): void
    {
        Schema::table('device_messages', fn (Blueprint $table) => $table->dropIndex('device_messages_dashboard_read'));
        Schema::table('device_commands', function (Blueprint $table) {
            $table->dropIndex('device_commands_dashboard_read');
            $table->dropIndex('device_commands_dashboard_recent');
        });
    }
};
