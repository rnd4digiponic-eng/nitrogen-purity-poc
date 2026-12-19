#include "storage/config_store.h"
#include "storage/crc32.h"
#include <Preferences.h>
#include <cmath>

namespace {
constexpr uint32_t MAGIC=0x4E504346U;
struct StoredConfig { uint32_t magic; uint32_t revision; AppConfig config; uint32_t crc; uint8_t committed; };
Preferences preferences;
bool readSlot(const char* key,StoredConfig& out){
    if(!preferences.isKey(key)) return false;
    if(preferences.getBytesLength(key)!=sizeof(out)) return false;
    if(preferences.getBytes(key,&out,sizeof(out))!=sizeof(out)) return false;
    const uint32_t expected=out.crc; out.crc=0;
    const uint32_t actual=crc32(&out,sizeof(out)); out.crc=expected;
    return out.magic==MAGIC && out.committed==1 && actual==expected;
}
}

bool ConfigStore::begin(){return preferences.begin("appcfg",false);}

bool ConfigStore::valid(const AppConfig& c) const {
    return c.schema_version==1 && c.revision>0 && validPressureConfig(c.pressure) && validCalibrationFactor(c.calibration.factor) &&
        c.measurement.default_timeout_ms>=10000 && c.measurement.default_timeout_ms<=600000 &&
        std::isfinite(c.measurement.other_gases_percent) && c.measurement.other_gases_percent>=0.0F && c.measurement.other_gases_percent<=20.0F &&
        c.measurement.sample_event_interval_ms>=1000 && c.measurement.sample_event_interval_ms<=10000 &&
        c.stability.window_samples>=5 && c.stability.window_samples<=60 &&
        c.stability.min_stable_duration_ms>=5000 && c.stability.min_stable_duration_ms<=120000 &&
        std::isfinite(c.stability.max_range_percent) && c.stability.max_range_percent>=0.001F && c.stability.max_range_percent<=5.0F &&
        std::isfinite(c.stability.max_stddev_percent) && c.stability.max_stddev_percent>=0.001F && c.stability.max_stddev_percent<=2.0F &&
        std::isfinite(c.stability.max_abs_slope_percent_per_s) && c.stability.max_abs_slope_percent_per_s>=0.0001F && c.stability.max_abs_slope_percent_per_s<=1.0F &&
        c.calibration.min_idle_hours>=10 && c.calibration.min_idle_hours<=720 &&
        std::isfinite(c.calibration.ambient_min_percent) && c.calibration.ambient_min_percent>=15.0F && c.calibration.ambient_min_percent<=20.95F &&
        std::isfinite(c.calibration.ambient_max_percent) && c.calibration.ambient_max_percent>=20.0F && c.calibration.ambient_max_percent<=23.0F && c.calibration.ambient_min_percent<c.calibration.ambient_max_percent &&
        c.calibration.auto_timeout_ms>=10000 && c.calibration.auto_timeout_ms<=600000 &&
        c.sensor.max_frame_age_ms>=1000 && c.sensor.max_frame_age_ms<=10000 &&
        c.sensor.frame_timeout_ms>=1000 && c.sensor.frame_timeout_ms<=10000 && c.sensor.read_timeout_ms>=1000 && c.sensor.read_timeout_ms<=10000 &&
        c.time.ntp_resync_hours>=1 && c.time.ntp_resync_hours<=24 && c.time.ntp_sync_timeout_ms>=3000 && c.time.ntp_sync_timeout_ms<=60000 &&
        c.time.ntp_max_valid_age_hours>=1 && c.time.ntp_max_valid_age_hours<=168 && c.time.ntp_urgent_cooldown_ms>=10000 && c.time.ntp_urgent_cooldown_ms<=600000 &&
        c.time.ntp_recent_sync_guard_ms>=60000 && c.time.ntp_recent_sync_guard_ms<=3600000 && c.time.command_clock_skew_tolerance_ms>=1000 && c.time.command_clock_skew_tolerance_ms<=30000 &&
        c.mqtt_keepalive_seconds>=15 && c.mqtt_keepalive_seconds<=120;
}

bool ConfigStore::load(AppConfig& output,bool& usedDefaults){
    StoredConfig a{},b{}; const bool va=readSlot("slot_a",a)&&valid(a.config); const bool vb=readSlot("slot_b",b)&&valid(b.config);
    if(!va&&!vb){output=AppConfig{};usedDefaults=true;return false;}
    output=(!vb||(va&&a.revision>=b.revision))?a.config:b.config; usedDefaults=false; return true;
}

bool ConfigStore::save(const AppConfig& input){
    if(!valid(input)) return false;
    StoredConfig a{},b{}; const bool va=readSlot("slot_a",a); const bool vb=readSlot("slot_b",b);
    const char* target=(!va||(vb&&b.revision>=a.revision))?"slot_a":"slot_b";
    StoredConfig record{MAGIC,input.revision,input,0,1}; record.crc=crc32(&record,sizeof(record));
    if(preferences.putBytes(target,&record,sizeof(record))!=sizeof(record)) return false;
    StoredConfig verify{}; return readSlot(target,verify)&&verify.revision==input.revision;
}
