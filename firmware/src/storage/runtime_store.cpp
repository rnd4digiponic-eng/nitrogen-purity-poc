#include "storage/runtime_store.h"
#include "storage/crc32.h"
#include <Preferences.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#include <cstring>

namespace {
Preferences prefs;
SemaphoreHandle_t mutex=nullptr;
constexpr uint32_t MAGIC=0x4E505254U;
constexpr uint32_t COUNTER_MAGIC=0x4E504D43U;
constexpr const char* COUNTER_KEY="meas_count";
struct Stored { uint32_t magic; RuntimeRecord value; uint32_t crc; };
struct StoredMeasurementCounter { uint32_t magic; uint32_t count; char lastMeasurementId[37]; uint32_t crc; };
struct Guard {
    bool locked=false;
    Guard(){locked=mutex&&xSemaphoreTake(mutex,portMAX_DELAY)==pdTRUE;}
    ~Guard(){if(locked)xSemaphoreGive(mutex);}
};
bool readRecord(RuntimeRecord& out){
    Stored record{};
    if(!prefs.isKey("record")||prefs.getBytesLength("record")!=sizeof(record)||
       prefs.getBytes("record",&record,sizeof(record))!=sizeof(record))return false;
    const uint32_t expected=record.crc;record.crc=0;
    if(record.magic!=MAGIC||expected!=crc32(&record,sizeof(record)))return false;
    out=record.value;return true;
}
bool writeRecord(const RuntimeRecord& value){
    Stored record{MAGIC,value,0};record.crc=crc32(&record,sizeof(record));
    if(prefs.putBytes("record",&record,sizeof(record))!=sizeof(record))return false;
    Stored check{};
    return prefs.getBytes("record",&check,sizeof(check))==sizeof(check)&&
        std::memcmp(&record,&check,sizeof(record))==0;
}
bool readCounter(StoredMeasurementCounter& out){
    StoredMeasurementCounter value{};
    if(!prefs.isKey(COUNTER_KEY)||prefs.getBytesLength(COUNTER_KEY)!=sizeof(value)||
       prefs.getBytes(COUNTER_KEY,&value,sizeof(value))!=sizeof(value))return false;
    const uint32_t expected=value.crc;value.crc=0;
    if(value.magic!=COUNTER_MAGIC||expected!=crc32(&value,sizeof(value)))return false;
    value.crc=expected;out=value;return true;
}
bool writeCounter(StoredMeasurementCounter value){
    value.magic=COUNTER_MAGIC;value.crc=0;value.crc=crc32(&value,sizeof(value));
    if(prefs.putBytes(COUNTER_KEY,&value,sizeof(value))!=sizeof(value))return false;
    StoredMeasurementCounter check{};
    return prefs.getBytes(COUNTER_KEY,&check,sizeof(check))==sizeof(check)&&
           std::memcmp(&value,&check,sizeof(value))==0;
}
}
bool RuntimeStore::begin(){
    if(!mutex)mutex=xSemaphoreCreateMutex();
    Guard lock;if(!lock.locked||!prefs.begin("runtime",false))return false;
    RuntimeRecord current{};
    const bool recordOk=!prefs.isKey("record")?writeRecord(current):readRecord(current);
    StoredMeasurementCounter counter{};
    bool counterOk=false;
    if(!prefs.isKey(COUNTER_KEY)){
        counter.magic=COUNTER_MAGIC;
        if(current.lastMeasurementId[0]){counter.count=1;std::strncpy(counter.lastMeasurementId,current.lastMeasurementId,sizeof(counter.lastMeasurementId)-1);}
        counterOk=writeCounter(counter);
    }else counterOk=readCounter(counter);
    // Heal a power interruption between the authoritative measurement record
    // and its auxiliary counter without changing the RuntimeRecord schema.
    if(recordOk&&counterOk&&current.lastMeasurementId[0]&&
       std::strcmp(counter.lastMeasurementId,current.lastMeasurementId)!=0){
        if(counter.count<UINT32_MAX)++counter.count;
        std::memset(counter.lastMeasurementId,0,sizeof(counter.lastMeasurementId));
        std::strncpy(counter.lastMeasurementId,current.lastMeasurementId,sizeof(counter.lastMeasurementId)-1);
        counterOk=writeCounter(counter);
    }
    measurementCount_=counter.count;measurementCounterHealthy_=counterOk;
    healthy_=recordOk&&counterOk;
    return true; // Keep diagnostics available even when the record is corrupt.
}
bool RuntimeStore::load(RuntimeRecord& out){
    Guard lock;
    if(!lock.locked||!readRecord(out)){out={};healthy_=false;return false;}
    return true;
}
bool RuntimeStore::saveOperation(const RuntimeRecord& value){
    Guard lock;RuntimeRecord current{};
    if(!lock.locked||!healthy_||!readRecord(current))return false;
    current.operation=value.operation;current.phase=value.phase;
    std::memcpy(current.previousBootId,value.previousBootId,sizeof(current.previousBootId));
    std::memcpy(current.targetVersion,value.targetVersion,sizeof(current.targetVersion));
    std::memcpy(current.previousVersion,value.previousVersion,sizeof(current.previousVersion));
    std::memcpy(current.firmwareId,value.firmwareId,sizeof(current.firmwareId));
    std::memcpy(current.firmwareSha256,value.firmwareSha256,sizeof(current.firmwareSha256));
    std::memcpy(current.targetPartition,value.targetPartition,sizeof(current.targetPartition));
    std::memcpy(current.operationReason,value.operationReason,sizeof(current.operationReason));
    const bool ok=writeRecord(current);if(!ok)healthy_=false;return ok;
}
bool RuntimeStore::setPressureFault(bool latched,const char*code,float pressure,uint32_t uptimeMs){
    Guard lock;RuntimeRecord current{};
    if(!lock.locked||!healthy_||!readRecord(current))return false;
    current.pressureFaultLatched=latched;
    std::memset(current.pressureFaultCode,0,sizeof(current.pressureFaultCode));
    if(latched&&code)std::strncpy(current.pressureFaultCode,code,sizeof(current.pressureFaultCode)-1);
    current.tripPressureMbar=pressure;current.tripUptimeMs=uptimeMs;
    const bool ok=writeRecord(current);if(!ok)healthy_=false;return ok;
}
bool RuntimeStore::clearOperation(){
    Guard lock;RuntimeRecord current{};
    if(!lock.locked||!healthy_||!readRecord(current))return false;
    current.operation={};current.phase=PendingPhase::None;
    std::memset(current.previousBootId,0,sizeof(current.previousBootId));
    std::memset(current.targetVersion,0,sizeof(current.targetVersion));
    std::memset(current.previousVersion,0,sizeof(current.previousVersion));
    std::memset(current.firmwareId,0,sizeof(current.firmwareId));
    std::memset(current.firmwareSha256,0,sizeof(current.firmwareSha256));
    std::memset(current.targetPartition,0,sizeof(current.targetPartition));
    std::memset(current.operationReason,0,sizeof(current.operationReason));
    const bool ok=writeRecord(current);if(!ok)healthy_=false;return ok;
}
bool RuntimeStore::recordMeasurement(const char*messageId,const char*bootId,uint32_t uptimeMs,
                                     const char*at,bool valid,float nitrogenPercent,
                                     const char*quality){
    Guard lock;RuntimeRecord current{};StoredMeasurementCounter counter{};
    if(!lock.locked||!healthy_||!readRecord(current)||!readCounter(counter))return false;
    const bool newMeasurement=messageId&&messageId[0]&&std::strcmp(counter.lastMeasurementId,messageId)!=0;
    std::memset(current.lastMeasurementId,0,sizeof(current.lastMeasurementId));
    if(messageId)std::strncpy(current.lastMeasurementId,messageId,sizeof(current.lastMeasurementId)-1);
    std::memset(current.lastMeasurementBootId,0,sizeof(current.lastMeasurementBootId));
    std::strncpy(current.lastMeasurementBootId,bootId?bootId:"",sizeof(current.lastMeasurementBootId)-1);
    current.lastMeasurementUptimeMs=uptimeMs;current.lastMeasurementTimeValid=valid;
    std::memset(current.lastMeasurementAt,0,sizeof(current.lastMeasurementAt));
    if(valid&&at)std::strncpy(current.lastMeasurementAt,at,sizeof(current.lastMeasurementAt)-1);
    current.lastMeasurementNitrogenPercent=nitrogenPercent;
    std::memset(current.lastMeasurementQuality,0,sizeof(current.lastMeasurementQuality));
    if(quality)std::strncpy(current.lastMeasurementQuality,quality,sizeof(current.lastMeasurementQuality)-1);
    if(!writeRecord(current)){healthy_=false;return false;}
    if(newMeasurement){
        if(counter.count<UINT32_MAX)++counter.count;
        std::memset(counter.lastMeasurementId,0,sizeof(counter.lastMeasurementId));
        std::strncpy(counter.lastMeasurementId,messageId,sizeof(counter.lastMeasurementId)-1);
        if(!writeCounter(counter)){healthy_=false;measurementCounterHealthy_=false;return false;}
        measurementCount_=counter.count;
    }
    return true;
}
bool RuntimeStore::measurementCount(uint32_t&output)const{
    if(!measurementCounterHealthy_.load())return false;
    output=measurementCount_.load();return true;
}
