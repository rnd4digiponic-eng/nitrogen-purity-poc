<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('firmware_deployments', function (Blueprint $table) {
            // Null means historical context was not recorded; never infer from today's file metadata.
            $table->string('release_environment', 16)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('firmware_deployments', fn (Blueprint $table) => $table->dropColumn('release_environment'));
    }
};
