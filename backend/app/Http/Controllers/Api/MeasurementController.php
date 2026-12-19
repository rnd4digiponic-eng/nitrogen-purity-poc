<?php

namespace App\Http\Controllers\Api;

use App\Application\DeviceAccessService;
use App\Domain\Measurement\Measurement;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class MeasurementController extends Controller
{
    public function export(Request $request, DeviceAccessService $access): StreamedResponse
    {
        $filters = $request->validate(['status' => ['nullable', 'in:completed,rejected,failed,terminal_timeout'], 'from' => ['nullable', 'date'], 'until' => ['nullable', 'date', 'after_or_equal:from']]);
        $query = Measurement::query()->with('device')->orderBy('id');
        if (! $access->isGlobal($request->user(), 'measurements.export')) {
            $query->whereIn('owner_id', $access->ownerIds($request->user(), 'measurements.export'));
            if ($request->user()->devices()->exists()) {
                $query->whereIn('device_id', $request->user()->devices()->pluck('devices.id'));
            }
        }
        if (! empty($filters['status'])) $query->where('status', $filters['status']);
        if (! empty($filters['from'])) $query->where('created_at', '>=', $filters['from']);
        if (! empty($filters['until'])) $query->where('created_at', '<=', $filters['until']);

        return response()->streamDownload(function () use ($query): void {
            $output = fopen('php://output', 'wb');
            fputcsv($output, ['measurement_id','device_id','hardware_id','owner_id','outlet_id','status','quality','started_at_utc','completed_at_utc','oxygen_raw_percent','calibration_factor','oxygen_calibrated_percent','nitrogen_percent_calculated','pp_o2_mbar','pressure_mbar_absolute','temperature_celsius','sample_count','error_code']);
            foreach ($query->cursor() as $row) {
                fputcsv($output, [$row->id,$row->device_id,$row->device?->hardware_id,$row->owner_id,$row->outlet_id,$row->status,$row->quality,$row->started_at?->toISOString(),$row->completed_at?->toISOString(),$row->oxygen_raw_percent,$row->calibration_factor,$row->oxygen_calibrated_percent,$row->nitrogen_percent_calculated,$row->pp_o2_mbar,$row->pressure_mbar,$row->temperature_celsius,$row->sample_count,$row->terminal_error_code]);
            }
            fclose($output);
        }, 'nitrogen-purity-measurements-'.now('UTC')->format('Ymd-His').'.csv', ['Content-Type' => 'text/csv; charset=UTF-8', 'Cache-Control' => 'private, no-store']);
    }
}
