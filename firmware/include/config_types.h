#pragma once
#include <stdint.h>
#include <string.h>
#include <math.h>

struct PressureSafetyConfig {
    uint16_t pressure_warning_mbar = 1100;
    uint16_t pressure_trip_mbar = 1150;
    uint16_t pressure_clear_mbar = 1050;
    uint8_t pressure_trip_consecutive_samples = 1;
    uint32_t pressure_clear_duration_ms = 10000;
};

struct StabilityConfig {
    uint8_t window_samples = 10;
    uint32_t min_stable_duration_ms = 10000;
    float max_range_percent = 0.05F;
    float max_stddev_percent = 0.02F;
    float max_abs_slope_percent_per_s = 0.005F;
};

struct SensorConfig {
    uint32_t max_frame_age_ms = 2500;
    uint32_t frame_timeout_ms = 2500;
    uint32_t read_timeout_ms = 5000;
};

struct MeasurementConfig {
    uint32_t default_timeout_ms = 120000;
    float other_gases_percent = 0.0F;
    uint32_t sample_event_interval_ms = 1000;
};

struct CalibrationConfig {
    float factor = 1.0F;
    uint16_t min_idle_hours = 72;
    float ambient_min_percent = 19.0F;
    float ambient_max_percent = 21.5F;
    uint32_t auto_timeout_ms = 120000;
};

struct TimeConfig {
    uint16_t ntp_resync_hours = 1;
    uint32_t ntp_sync_timeout_ms = 10000;
    uint16_t ntp_max_valid_age_hours = 24;
    uint32_t ntp_urgent_cooldown_ms = 60000;
    uint32_t ntp_recent_sync_guard_ms = 300000;
    uint32_t command_clock_skew_tolerance_ms = 5000;
};

struct AppConfig {
    uint32_t schema_version = 1;
    uint32_t revision = 1;
    MeasurementConfig measurement{};
    StabilityConfig stability{};
    CalibrationConfig calibration{};
    SensorConfig sensor{};
    PressureSafetyConfig pressure{};
    TimeConfig time{};
    uint16_t mqtt_keepalive_seconds = 30;
    bool buzzer_enabled = true;
};

enum class WifiSlot : uint8_t { Primary, Backup, Factory, None };

struct WifiProfile {
    WifiSlot slot = WifiSlot::None;
    bool enabled = false;
    char ssid[33]{};
    char password[65]{};
    uint8_t priority = 0;
    bool immutable = false;
};

struct WifiConfigRecord {
    uint32_t schema_version = 1;
    uint32_t revision = 1;
    WifiProfile primary{};
    WifiProfile backup{};
};

inline bool validPressureConfig(const PressureSafetyConfig& value) {
    return value.pressure_clear_mbar >= 500 &&
           value.pressure_clear_mbar < value.pressure_warning_mbar &&
           value.pressure_warning_mbar < value.pressure_trip_mbar &&
           value.pressure_trip_mbar < 1200 &&
           value.pressure_trip_consecutive_samples >= 1 &&
           value.pressure_trip_consecutive_samples <= 3 &&
           value.pressure_clear_duration_ms >= 1000 &&
           value.pressure_clear_duration_ms <= 60000;
}

inline bool validCalibrationFactor(float factor) {
    return isfinite(factor) && factor >= 0.5F && factor <= 1.5F;
}
