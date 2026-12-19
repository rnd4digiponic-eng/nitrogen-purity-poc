<?php

namespace App\Http\Controllers\Api;

use App\Application\AuditLogger;
use App\Application\DeviceAccessService;
use App\Domain\Fleet\Device;
use App\Domain\Messaging\DeviceMessage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

final class ConfigurationController extends Controller
{
    public function config(Request $request, Device $device, DeviceAccessService $access): JsonResponse
    {
        abort_unless($access->allows($request->user(), $device, 'config.view'), 404);
        $record = DB::table('device_configs')->where('device_id', $device->id)->first();

        return response()->json(['data' => $record === null ? null : [
            'device_id' => $device->id,
            'revision' => (int) $record->revision,
            'config' => json_decode($record->config, true, 64, JSON_THROW_ON_ERROR),
            'synced_at' => $record->synced_at,
        ], 'meta' => ['source' => 'database_projection', 'request_id' => $request->attributes->get('request_id')]]);
    }

    public function wifi(Request $request, Device $device, DeviceAccessService $access, AuditLogger $audit): JsonResponse
    {
        abort_unless($access->allows($request->user(), $device, 'wifi.view_secret'), 404);
        $includePasswords = $request->boolean('include_passwords');
        $request->validate(['slot' => ['sometimes', 'required', 'in:primary,backup,factory']]);
        $slot = $request->query('slot');
        $purpose = trim((string) $request->query('purpose'));
        if ($includePasswords) {
            abort_if($device->current_owner_id === null, 409, 'DEVICE_ASSIGNMENT_REQUIRED');
            if ($slot !== null) {
                $purpose = 'Menampilkan password profil '.ucfirst($slot).' melalui dashboard.';
            } else {
                $request->validate(['purpose' => ['required', 'string', 'min:3', 'max:255']]);
            }
        }
        $stored = DB::table('device_wifi_profiles')->where('device_id', $device->id)->orderBy('slot')->get();
        $profiles = $stored->filter(fn ($row) => $slot === null || $row->slot === $slot)->map(
            static fn ($row): array => [
                'slot' => $row->slot,
                'enabled' => (bool) $row->enabled,
                'ssid' => Crypt::decryptString($row->ssid),
                'password' => $includePasswords ? Crypt::decryptString($row->password) : '********',
                'revision' => (int) $row->revision,
                'verified_at' => $row->verified_at,
            ]
        )->values()->all();
        abort_if($slot !== null && $profiles === [], 404);
        // Durable redacted responses provide reading metadata; verified_at also
        // changes on writes and must not be presented as a reading timestamp.
        $responses = DeviceMessage::query()->where('device_id', $device->id)
            ->where('topic_kind', 'response')->where('status', 'completed')
            ->whereIn('name', ['wifi.config.read', 'wifi.config.update']);
        $latest = (clone $responses)->orderByDesc('id')->first();
        $read = (clone $responses)->where('name', 'wifi.config.read')->orderByDesc('id')->first();
        $revision = $stored->max('revision');
        $responseRevision = data_get($latest?->payload, 'data.wifi_revision');
        if ($responseRevision !== null) $revision = max($revision ?? 0, $responseRevision);
        if ($includePasswords) {
            DB::table('wifi_secret_access_audits')->insert([
                'user_id' => $request->user()->id,
                'device_id' => $device->id,
                'owner_id' => $device->current_owner_id,
                'purpose' => $purpose,
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent(),
                'accessed_at' => now('UTC'),
            ]);
            $audit->write('wifi.secret_viewed', 'device', $device->id, null, ['purpose' => $purpose, 'profile_count' => count($profiles), 'slot' => $slot], $request, ownerId: $device->current_owner_id, deviceId: $device->id);
        }

        return response()->json(['data' => $profiles, 'meta' => [
            'source' => 'database_projection', 'passwords_included' => $includePasswords,
            'wifi_revision' => $revision === null ? null : (int) $revision,
            'last_read_at' => $read?->received_at?->toISOString(),
            'active_slot' => data_get($latest?->payload, 'data.active_slot'),
            'active_slot_observed_at' => $latest?->received_at?->toISOString(),
            'request_id' => $request->attributes->get('request_id'),
        ]])
            ->header('Cache-Control', 'private, no-store');
    }
}
