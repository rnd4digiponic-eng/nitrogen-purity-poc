<?php

namespace App\Http\Controllers;

use App\Application\DeviceAccessService;
use App\Domain\Fleet\Device;
use Illuminate\Http\Request;

final class DashboardSearchController
{
    public function __invoke(Request $request, DeviceAccessService $access)
    {
        $input = $request->validate(['q' => ['required', 'string', 'min:2', 'max:80']]);
        $query = mb_strtolower(trim($input['q']));
        $results = [];
        if ($request->user()->hasPermission('devices.view') && mb_strlen($query) >= 2) {
            $devices = Device::query()->select(['id', 'name', 'hardware_id']);
            $access->constrainDevices($devices, $request->user());
            // Iterate the authorized scope in chunks; never send the full fleet to the browser.
            foreach ($devices->lazyById(200) as $device) {
                $score = $this->score($query, $device->name, $device->hardware_id);
                if ($score === 0) continue;
                $results[] = ['label' => $device->name, 'detail' => $device->hardware_id,
                    'url' => route('devices.show', $device), 'score' => $score];
                usort($results, fn ($a, $b) => ($b['score'] <=> $a['score']) ?: strcmp($a['label'], $b['label']));
                $results = array_slice($results, 0, 8);
            }
        }
        return response()->json(['data' => $results])->header('Cache-Control', 'private, no-store');
    }

    private function score(string $query, string $name, string $hardware): int
    {
        $name = mb_strtolower($name);
        if ($query === $hardware || $query === $name) return 100;
        if (str_contains($hardware, $query) || str_contains($name, $query)) return 90;
        // Hardware IDs require an exact substring. Typo tolerance applies only to names.
        if (preg_match('/^[a-f0-9]{6,}$/', $query)) return 0;
        $tokens = preg_split('/[^\pL\pN]+/u', $query, -1, PREG_SPLIT_NO_EMPTY);
        $words = preg_split('/[^\pL\pN]+/u', $name, -1, PREG_SPLIT_NO_EMPTY);
        if (! $tokens) return 0;
        $score = 80;
        foreach ($tokens as $token) {
            $best = 0;
            foreach ($words as $word) {
                if (str_starts_with($word, $token)) { $best = 80; break; }
                $length = mb_strlen($token);
                if ($length >= 3 && abs(mb_strlen($word) - $length) <= 2
                    && levenshtein($token, $word) <= ($length >= 6 ? 2 : 1)) $best = max($best, 50);
            }
            if ($best === 0) return 0;
            $score = min($score, $best);
        }
        return $score;
    }
}
