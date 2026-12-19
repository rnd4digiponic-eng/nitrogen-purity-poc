<?php

namespace App\Support;

/** Versioned product baseline; never derive defaults from the current device values. */
final class ConfigurationDefaults
{
    public static function profile(): array
    {
        return ['version'=>'V2.4', 'values'=>[
            'measurement.default_timeout_ms'=>120000,
            'measurement.sample_event_interval_ms'=>1000,
            'measurement.other_gases_percent'=>0,
            'stability.window_samples'=>10,
            'stability.min_stable_duration_ms'=>10000,
            'stability.max_range_percent'=>0.05,
            'stability.max_stddev_percent'=>0.02,
            'stability.max_abs_slope_percent_per_s'=>0.005,
            'sensor.max_frame_age_ms'=>2500,
            'sensor.frame_timeout_ms'=>2500,
            'sensor.read_timeout_ms'=>5000,
            'calibration.min_idle_hours'=>72,
            'calibration.ambient_min_percent'=>19,
            'calibration.ambient_max_percent'=>21.5,
            'calibration.auto_timeout_ms'=>120000,
            'pressure.clear_mbar'=>1050,
            'pressure.warning_mbar'=>1100,
            'pressure.trip_mbar'=>1150,
            'pressure.trip_consecutive_samples'=>1,
            'pressure.clear_duration_ms'=>10000,
            'buzzer.enabled'=>true,
            'time.ntp_resync_hours'=>1,
            'time.ntp_sync_timeout_ms'=>10000,
            'time.ntp_max_valid_age_hours'=>24,
            'time.ntp_urgent_cooldown_ms'=>60000,
            'time.ntp_recent_sync_guard_ms'=>300000,
            'time.command_clock_skew_tolerance_ms'=>5000,
            'mqtt.keepalive_seconds'=>30,
        ], 'provisional'=>[
            'stability.max_range_percent', 'stability.max_stddev_percent',
            'stability.max_abs_slope_percent_per_s',
        ]];
    }
}
