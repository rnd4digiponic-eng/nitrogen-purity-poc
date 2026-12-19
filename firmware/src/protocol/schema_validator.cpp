#include "protocol/schema_validator.h"
#include "protocol/message_id.h"
#include "error_codes.h"
#include <cstring>
#include <cmath>
#include <cctype>

namespace {
bool hasKey(JsonObjectConst data,const char* key){return !data[key].isUnbound();}
bool exactKeys(JsonObjectConst data,const char* const* allowed,size_t allowedCount,const char* const* required,size_t requiredCount,char* error,size_t n){
    for(JsonPairConst pair:data){bool found=false;for(size_t i=0;i<allowedCount;++i)if(std::strcmp(pair.key().c_str(),allowed[i])==0){found=true;break;}if(!found){std::snprintf(error,n,"data.%s",pair.key().c_str());return false;}}
    for(size_t i=0;i<requiredCount;++i){
        if(!hasKey(data,required[i])){
            std::snprintf(error,n,"data.%s",required[i]);
            return false;
        }
    }
    return true;
}
bool boundedU32(JsonVariantConst v,uint32_t min,uint32_t max,uint32_t& out){if(!v.is<uint32_t>())return false;out=v.as<uint32_t>();return out>=min&&out<=max;}
bool copyString(JsonVariantConst v,char* out,size_t cap,size_t minLen=0){if(!v.is<const char*>())return false;const char*s=v.as<const char*>();const size_t len=strnlen(s,cap);if(len<minLen||len>=cap)return false;std::memcpy(out,s,len+1);return true;}
bool oneOf(const char*value,const char*const*allowed,size_t count){if(!value)return false;for(size_t i=0;i<count;++i)if(std::strcmp(value,allowed[i])==0)return true;return false;}
bool boundedText(JsonVariantConst v,size_t minLength,size_t maxLength){if(!v.is<const char*>())return false;const size_t length=strnlen(v.as<const char*>(),maxLength+1);return length>=minLength&&length<=maxLength;}
bool lowerHex64(const char*value){if(!value||std::strlen(value)!=64)return false;for(size_t i=0;i<64;++i)if(!std::isdigit(static_cast<unsigned char>(value[i]))&&(value[i]<'a'||value[i]>'f'))return false;return true;}
bool semverLike(const char*value){
    if(!value||!*value)return false;
    const char*p=value;
    for(uint8_t part=0;part<3;++part){
        if(!std::isdigit(static_cast<unsigned char>(*p)))return false;
        while(std::isdigit(static_cast<unsigned char>(*p)))++p;
        if(part<2){if(*p!='.')return false;++p;}
    }
    if(*p=='\0')return true;
    if(*p!='-'&&*p!='+')return false;
    ++p;if(*p=='\0')return false;
    bool segmentHasCharacter=false;
    for(;*p;++p){
        if(*p=='.'){if(!segmentHasCharacter)return false;segmentHasCharacter=false;continue;}
        if(!std::isalnum(static_cast<unsigned char>(*p))&&*p!='-')return false;
        segmentHasCharacter=true;
    }
    return segmentHasCharacter;
}
}

CommandType SchemaValidator::commandType(const char*n){
    if(!n)return CommandType::Unknown;
    static const struct{const char*name;CommandType type;} map[]={
        {"device.ping",CommandType::DevicePing},{"device.snapshot.read",CommandType::DeviceSnapshotRead},{"device.restart",CommandType::DeviceRestart},{"measurement.start",CommandType::MeasurementStart},{"measurement.cancel",CommandType::MeasurementCancel},{"sensor.read",CommandType::SensorRead},{"sensor.stream.start",CommandType::SensorStreamStart},{"sensor.stream.stop",CommandType::SensorStreamStop},{"config.read",CommandType::ConfigRead},{"config.update",CommandType::ConfigUpdate},{"wifi.config.read",CommandType::WifiConfigRead},{"wifi.config.update",CommandType::WifiConfigUpdate},{"calibration.auto.start",CommandType::CalibrationAutoStart},{"calibration.manual.apply",CommandType::CalibrationManualApply},{"fault.reset",CommandType::FaultReset},{"firmware.update",CommandType::FirmwareUpdate}};
    for(const auto&m:map){
        if(std::strcmp(n,m.name)==0)return m.type;
    }
    return CommandType::Unknown;
}

bool SchemaValidator::validateData(CommandType type,JsonObjectConst d,ParsedCommand&o,char*e,size_t n){
    if(d.isNull()){std::snprintf(e,n,"data");return false;}
    switch(type){
        case CommandType::DevicePing:{const char* a[]={};return exactKeys(d,a,0,a,0,e,n);}
        case CommandType::DeviceSnapshotRead:{const char*a[]={"sections"};if(!exactKeys(d,a,1,a,0,e,n))return false;if(!hasKey(d,"sections")){o.sectionMask=snapshotsection::All;return true;}if(!d["sections"].is<JsonArrayConst>()||d["sections"].size()>10){std::snprintf(e,n,"data.sections");return false;}if(d["sections"].size()==0){o.sectionMask=snapshotsection::All;return true;}const char*valid[]={"identity","connectivity","fsm","sensor","last_measurement","calibration","config","firmware","memory","faults"};uint16_t seen=0;for(JsonVariantConst item:d["sections"].as<JsonArrayConst>()){if(!item.is<const char*>())return false;uint8_t index=0;while(index<10&&std::strcmp(item.as<const char*>(),valid[index])!=0)++index;if(index==10||(seen&(1U<<index)))return false;seen|=1U<<index;}o.sectionMask=seen;return true;}
        case CommandType::DeviceRestart:{const char*a[]={"delay_ms","reason"};if(!exactKeys(d,a,2,a,2,e,n))return false;return boundedU32(d["delay_ms"],500,10000,o.rebootDelayMs)&&copyString(d["reason"],o.reason,sizeof(o.reason),1);}
        case CommandType::MeasurementStart:{const char*a[]={"trigger","timeout_ms","emit_samples","sample_interval_ms","request_context"};const char*r[]={"trigger","timeout_ms","emit_samples"};if(!exactKeys(d,a,5,r,3,e,n)||!boundedU32(d["timeout_ms"],10000,600000,o.timeoutMs)||!d["emit_samples"].is<bool>())return false;const char*triggers[]={"dashboard","schedule","api","maintenance"};if(!d["trigger"].is<const char*>()||!oneOf(d["trigger"],triggers,4)||(hasKey(d,"request_context")&&!boundedText(d["request_context"],0,64)))return false;o.emitSamples=d["emit_samples"];if(o.emitSamples){if(!hasKey(d,"sample_interval_ms")||!boundedU32(d["sample_interval_ms"],1000,10000,o.intervalMs))return false;}else if(hasKey(d,"sample_interval_ms"))return false;return true;}
        case CommandType::MeasurementCancel:{const char*a[]={"measurement_id","reason"};if(!exactKeys(d,a,2,a,2,e,n)||!d["measurement_id"].is<const char*>()||!MessageId::validUuidV4(d["measurement_id"])||!boundedText(d["reason"],1,79))return false;return copyString(d["measurement_id"],o.targetOperationId,sizeof(o.targetOperationId),36)&&copyString(d["reason"],o.reason,sizeof(o.reason),1);}
        case CommandType::SensorRead:{const char*a[]={"max_age_ms"};if(!exactKeys(d,a,1,a,1,e,n))return false;if(!boundedU32(d["max_age_ms"],1000,10000,o.maxAgeMs)){std::snprintf(e,n,"data.max_age_ms");return false;}return true;}
        case CommandType::SensorStreamStart:{const char*a[]={"interval_ms","duration_ms","max_samples"};if(!exactKeys(d,a,3,a,3,e,n)||!boundedU32(d["interval_ms"],1000,10000,o.intervalMs)||!boundedU32(d["duration_ms"],1000,600000,o.durationMs)||!d["max_samples"].is<uint16_t>())return false;o.maxSamples=d["max_samples"];return o.maxSamples>=1&&o.maxSamples<=600;}
        case CommandType::SensorStreamStop:{const char*a[]={"stream_id"};if(!exactKeys(d,a,1,a,1,e,n)||!d["stream_id"].is<const char*>()||!MessageId::validUuidV4(d["stream_id"]))return false;return copyString(d["stream_id"],o.targetOperationId,sizeof(o.targetOperationId),36);}
        case CommandType::ConfigRead:{const char*a[]={"sections"};if(!exactKeys(d,a,1,a,0,e,n))return false;if(!hasKey(d,"sections")){o.sectionMask=configsection::All;return true;}if(!d["sections"].is<JsonArrayConst>()||d["sections"].size()<1||d["sections"].size()>8)return false;const char*valid[]={"measurement","stability","calibration","sensor","pressure","buzzer","time","mqtt","all"};uint16_t seen=0;bool all=false;for(JsonVariantConst item:d["sections"].as<JsonArrayConst>()){if(!item.is<const char*>())return false;uint8_t index=0;while(index<9&&std::strcmp(item.as<const char*>(),valid[index])!=0)++index;if(index==9||(seen&(1U<<index)))return false;if(index==8){all=true;}else if(seen&(1U<<index))return false;else seen|=1U<<index;}if(all&&d["sections"].size()!=1)return false;o.sectionMask=all?configsection::All:seen;return true;}
        case CommandType::ConfigUpdate:{const char*a[]={"expected_revision","changes","reason"};if(!exactKeys(d,a,3,a,3,e,n)||!d["expected_revision"].is<uint32_t>()||!d["changes"].is<JsonArrayConst>()||d["changes"].size()<1||d["changes"].size()>20)return false;o.expectedRevision=d["expected_revision"];return copyString(d["reason"],o.reason,sizeof(o.reason),1);}
        case CommandType::WifiConfigRead:{const char*a[]={"include_passwords"};if(!exactKeys(d,a,1,a,1,e,n)||!d["include_passwords"].is<bool>())return false;o.includePasswords=d["include_passwords"];return o.includePasswords;}
        case CommandType::WifiConfigUpdate:{const char*a[]={"expected_revision","slot","enabled","ssid","password","verify_timeout_ms","reason"};const char*r[]={"expected_revision","slot","enabled","verify_timeout_ms","reason"};if(!exactKeys(d,a,7,r,5,e,n)||!d["expected_revision"].is<uint32_t>()||!d["enabled"].is<bool>()||!boundedU32(d["verify_timeout_ms"],10000,120000,o.verifyTimeoutMs))return false;o.expectedRevision=d["expected_revision"];o.enabled=d["enabled"];if(!copyString(d["slot"],o.slot,sizeof(o.slot),1)||!(std::strcmp(o.slot,"primary")==0||std::strcmp(o.slot,"backup")==0)||!copyString(d["reason"],o.reason,sizeof(o.reason),1))return false;if(o.enabled)return copyString(d["ssid"],o.ssid,sizeof(o.ssid),1)&&copyString(d["password"],o.password,sizeof(o.password),8);return !hasKey(d,"ssid")&&!hasKey(d,"password");}
        case CommandType::CalibrationAutoStart:{const char*a[]={"target_oxygen_percent","timeout_ms","acknowledge_ambient_assumption","reason"};if(!exactKeys(d,a,4,a,4,e,n)||!d["target_oxygen_percent"].is<float>()||!d["acknowledge_ambient_assumption"].is<bool>()||!boundedU32(d["timeout_ms"],10000,600000,o.timeoutMs))return false;o.targetOxygenPercent=d["target_oxygen_percent"];o.acknowledgeAmbient=d["acknowledge_ambient_assumption"];return std::fabs(o.targetOxygenPercent-20.95F)<0.0001F&&o.acknowledgeAmbient&&copyString(d["reason"],o.reason,sizeof(o.reason),1);}
        case CommandType::CalibrationManualApply:{const char*a[]={"factor","reason"};if(!exactKeys(d,a,2,a,2,e,n)||!d["factor"].is<float>())return false;o.factor=d["factor"];return validCalibrationFactor(o.factor)&&copyString(d["reason"],o.reason,sizeof(o.reason),1);}
        case CommandType::FaultReset:{const char*a[]={"fault_codes","reason"};if(!exactKeys(d,a,2,a,2,e,n)||!d["fault_codes"].is<JsonArrayConst>()||d["fault_codes"].size()>10||!boundedText(d["reason"],1,79))return false;uint8_t mask=0;for(JsonVariantConst item:d["fault_codes"].as<JsonArrayConst>()){if(!boundedText(item,1,39))return false;const char*code=item.as<const char*>();uint8_t bit=0;if(std::strcmp(code,errors::PRESSURE_OVER_LIMIT)==0||std::strcmp(code,errors::PRESSURE_SENSOR_INVALID_DURING_FLOW)==0)bit=faultmask::Pressure;else if(std::strcmp(code,errors::SENSOR_FRAME_TIMEOUT)==0||std::strcmp(code,errors::LUMINOX_INVALID_FRAME)==0||std::strcmp(code,errors::LUMINOX_STATUS_ERROR)==0||std::strcmp(code,errors::LUMINOX_VALUE_OUT_OF_RANGE)==0)bit=faultmask::Sensor;else return false;if(mask&bit)return false;mask|=bit;}o.faultResetMask=mask?mask:faultmask::All;return copyString(d["reason"],o.reason,sizeof(o.reason),1);}
        case CommandType::FirmwareUpdate:{const char*a[]={"firmware_id","version","url","sha256","size_bytes","allow_downgrade","reboot_delay_ms"};if(!exactKeys(d,a,7,a,7,e,n)||!d["firmware_id"].is<const char*>()||!MessageId::validUuidV4(d["firmware_id"])||!d["size_bytes"].is<uint32_t>()||!d["allow_downgrade"].is<bool>()||!boundedU32(d["reboot_delay_ms"],1000,30000,o.rebootDelayMs))return false;o.sizeBytes=d["size_bytes"];o.allowDowngrade=d["allow_downgrade"];if(o.sizeBytes<1||o.sizeBytes>0x1D0000||!copyString(d["firmware_id"],o.firmwareId,sizeof(o.firmwareId),36)||!copyString(d["version"],o.version,sizeof(o.version),1)||!semverLike(o.version)||!copyString(d["url"],o.url,sizeof(o.url),8)||std::strncmp(o.url,"https://",8)!=0||!copyString(d["sha256"],o.sha256,sizeof(o.sha256),64))return false;return lowerHex64(o.sha256);}
        default:return false;
    }
}

bool SchemaValidator::isReadOnly(CommandType t){return t==CommandType::DevicePing||t==CommandType::DeviceSnapshotRead||t==CommandType::SensorRead||t==CommandType::ConfigRead||t==CommandType::WifiConfigRead;}
bool SchemaValidator::isSafeStop(CommandType t){return t==CommandType::MeasurementCancel||t==CommandType::SensorStreamStop;}
bool SchemaValidator::isAsync(CommandType t){return t==CommandType::DeviceRestart||t==CommandType::MeasurementStart||t==CommandType::SensorStreamStart||t==CommandType::WifiConfigUpdate||t==CommandType::CalibrationAutoStart||t==CommandType::FirmwareUpdate;}
