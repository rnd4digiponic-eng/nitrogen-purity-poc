#include "app/app_context.h"
#include "board_config.h"
#include "protocol/message_id.h"
#include <LittleFS.h>
#include <esp_mac.h>
#include <cstdio>
#include <cstring>

AppContext app;

bool AppContext::begin(){
    solenoid.begin();
    buzzer.begin();
    uint8_t mac[6]{};
    if(esp_efuse_mac_get_default(mac)!=ESP_OK) return false;
    std::snprintf(hardwareId,sizeof(hardwareId),"%02x%02x%02x%02x%02x%02x",mac[0],mac[1],mac[2],mac[3],mac[4],mac[5]);
    if(std::strlen(hardwareId)!=12U||!MessageId::validHardwareId(hardwareId))return false;
    MessageId::generate(bootId);
    // Never auto-format here. An automatic format could erase mandatory
    // terminal/alarm records before they are replayed after a mount failure.
    if(!LittleFS.begin(false,board::LITTLEFS_BASE_PATH,board::LITTLEFS_MAX_OPEN_FILES,
                       board::LITTLEFS_PARTITION_LABEL))return false;
    if(!configStore.begin()||!wifiStore.begin()||!calibrationStore.begin()||!outboxStore.begin()||!runtimeStore.begin())return false;
    if(!dedupStore.begin()||!runtimeStore.healthy())storageFaultLatched=true;
    RuntimeRecord persistedRuntime{};
    snapshot_.recoveryPending=runtimeStore.load(persistedRuntime)&&persistedRuntime.phase!=PendingPhase::None;
    bool defaults=false;configStore.load(config,defaults);wifiStore.load(wifiConfig);calibrationStore.load(calibration);config.calibration.factor=calibration.factor;
    inboundQueue=xQueueCreate(buildcfg::INBOUND_POOL_COUNT,sizeof(InboundMqttMessage));
    outboundQueue=xQueueCreate(buildcfg::OUTBOUND_POOL_COUNT,sizeof(OutboundMqttMessage));
    sensorSampleQueue=xQueueCreate(buildcfg::SENSOR_QUEUE_LENGTH,sizeof(SensorSample));
    sensorSafetyQueue=xQueueCreate(4,sizeof(SensorSafetySignal));
    controlCommandQueue=xQueueCreate(buildcfg::CONTROL_COMMAND_QUEUE_LENGTH,sizeof(ControlCommand));
    controlResultQueue=xQueueCreate(buildcfg::CONTROL_RESULT_QUEUE_LENGTH,sizeof(ControlResult));
    buzzerQueue=xQueueCreate(buildcfg::BUZZER_QUEUE_LENGTH,sizeof(BuzzerRequest));
    otaRequestQueue=xQueueCreate(1,sizeof(OtaRequest));
    wifiUpdateQueue=xQueueCreate(1,sizeof(WifiUpdateRequest));
    ntpRequestQueue=xQueueCreate(1,sizeof(uint8_t));
    eventRequestQueue=xQueueCreate(buildcfg::EVENT_REQUEST_QUEUE_LENGTH,sizeof(EventRequest));
    lwtBuildRequestQueue=xQueueCreate(1,sizeof(LwtBuildRequest));
    lwtPayloadQueue=xQueueCreate(1,sizeof(LwtPayload));
    snapshotMutex=xSemaphoreCreateMutex();
    configMutex=xSemaphoreCreateMutex();wifiConfigMutex=xSemaphoreCreateMutex();
    return inboundQueue&&outboundQueue&&sensorSampleQueue&&sensorSafetyQueue&&controlCommandQueue&&controlResultQueue&&buzzerQueue&&otaRequestQueue&&wifiUpdateQueue&&ntpRequestQueue&&eventRequestQueue&&lwtBuildRequestQueue&&lwtPayloadQueue&&snapshotMutex&&configMutex&&wifiConfigMutex;
}

int AppContext::acquireInbound(){portENTER_CRITICAL(&poolMux_);for(uint8_t i=0;i<buildcfg::INBOUND_POOL_COUNT;++i)if(!inboundUsed_[i]){inboundUsed_[i]=true;portEXIT_CRITICAL(&poolMux_);return i;}portEXIT_CRITICAL(&poolMux_);return -1;}
void AppContext::releaseInbound(uint8_t i){if(i>=buildcfg::INBOUND_POOL_COUNT)return;portENTER_CRITICAL(&poolMux_);inboundUsed_[i]=false;inboundPool_[i][0]='\0';portEXIT_CRITICAL(&poolMux_);}
char* AppContext::inboundBuffer(uint8_t i){return i<buildcfg::INBOUND_POOL_COUNT?inboundPool_[i]:nullptr;}
int AppContext::acquireOutbound(){portENTER_CRITICAL(&poolMux_);for(uint8_t i=0;i<buildcfg::OUTBOUND_POOL_COUNT;++i)if(!outboundUsed_[i]){outboundUsed_[i]=true;portEXIT_CRITICAL(&poolMux_);return i;}portEXIT_CRITICAL(&poolMux_);return -1;}
void AppContext::releaseOutbound(uint8_t i){if(i>=buildcfg::OUTBOUND_POOL_COUNT)return;portENTER_CRITICAL(&poolMux_);outboundUsed_[i]=false;outboundPool_[i][0]='\0';portEXIT_CRITICAL(&poolMux_);}
char* AppContext::outboundBuffer(uint8_t i){return i<buildcfg::OUTBOUND_POOL_COUNT?outboundPool_[i]:nullptr;}
bool AppContext::copySnapshot(RuntimeSnapshot& out){if(xSemaphoreTake(snapshotMutex,pdMS_TO_TICKS(10))!=pdTRUE)return false;out=snapshot_;xSemaphoreGive(snapshotMutex);return true;}
void AppContext::updateControlSnapshot(const RuntimeSnapshot& in){
    if(xSemaphoreTake(snapshotMutex,pdMS_TO_TICKS(10))!=pdTRUE)return;
    snapshot_.state=in.state;snapshot_.operation=in.operation;snapshot_.sensor=in.sensor;
    snapshot_.measurementMean=in.measurementMean;
    snapshot_.measurementStability=in.measurementStability;
    snapshot_.calibrationStability=in.calibrationStability;
    snapshot_.measurementSampleCount=in.measurementSampleCount;
    snapshot_.calibrationIdleHours=in.calibrationIdleHours;
    snapshot_.solenoidOpen=in.solenoidOpen;snapshot_.pressureFaultLatched=in.pressureFaultLatched;
    snapshot_.pressureWarningActive=in.pressureWarningActive;
    snapshot_.pressureResetEligible=in.pressureResetEligible;
    snapshot_.pressureSafeDurationMs=in.pressureSafeDurationMs;
    snapshot_.sensorFaultLatched=in.sensorFaultLatched;
    std::memcpy(snapshot_.pressureFaultCode,in.pressureFaultCode,sizeof(snapshot_.pressureFaultCode));
    xSemaphoreGive(snapshotMutex);
}
void AppContext::updateNetworkSnapshot(const RuntimeSnapshot& in){
    if(xSemaphoreTake(snapshotMutex,pdMS_TO_TICKS(10))!=pdTRUE)return;
    snapshot_.wifiConnected=in.wifiConnected;snapshot_.wifiConnecting=in.wifiConnecting;
    snapshot_.mqttConnected=in.mqttConnected;snapshot_.mqttConnecting=in.mqttConnecting;
    snapshot_.timeValid=in.timeValid;snapshot_.connectionSequence=in.connectionSequence;
    snapshot_.rssiDbm=in.rssiDbm;
    snapshot_.wifiAttempt=in.wifiAttempt;snapshot_.mqttAttempt=in.mqttAttempt;
    snapshot_.wifiRetryMs=in.wifiRetryMs;snapshot_.mqttRetryMs=in.mqttRetryMs;
    std::memcpy(snapshot_.activeWifiSlot,in.activeWifiSlot,sizeof(snapshot_.activeWifiSlot));
    std::memcpy(snapshot_.activeWifiSsid,in.activeWifiSsid,sizeof(snapshot_.activeWifiSsid));
    std::memcpy(snapshot_.ipAddress,in.ipAddress,sizeof(snapshot_.ipAddress));
    xSemaphoreGive(snapshotMutex);
}
void AppContext::setDisplayNotice(const DisplayNotice& notice){
    if(xSemaphoreTake(snapshotMutex,portMAX_DELAY)!=pdTRUE)return;
    snapshot_.displayNotice=notice;
    xSemaphoreGive(snapshotMutex);
}
void AppContext::setOtaDisplay(const OtaDisplayStatus& status){
    if(xSemaphoreTake(snapshotMutex,portMAX_DELAY)!=pdTRUE)return;
    snapshot_.otaDisplay=status;
    xSemaphoreGive(snapshotMutex);
}
void AppContext::clearOtaDisplay(){
    if(xSemaphoreTake(snapshotMutex,portMAX_DELAY)!=pdTRUE)return;
    snapshot_.otaDisplay={};
    xSemaphoreGive(snapshotMutex);
}
void AppContext::setRecoveryPending(bool pending){
    if(xSemaphoreTake(snapshotMutex,portMAX_DELAY)==pdTRUE){snapshot_.recoveryPending=pending;xSemaphoreGive(snapshotMutex);}
}
void AppContext::setRecoveryTerminal(const char*id){
    if(xSemaphoreTake(snapshotMutex,portMAX_DELAY)!=pdTRUE)return;
    std::strncpy(recoveryTerminalId_,id,36);snapshot_.recoveryPending=true;
    xSemaphoreGive(snapshotMutex);
}
void AppContext::acknowledgeRecovery(const char*id){
    if(xSemaphoreTake(snapshotMutex,portMAX_DELAY)!=pdTRUE)return;
    if(recoveryTerminalId_[0]&&std::strcmp(recoveryTerminalId_,id)==0){
        recoveryTerminalId_[0]='\0';snapshot_.recoveryPending=false;
    }
    xSemaphoreGive(snapshotMutex);
}
uint32_t AppContext::nextEventSequence(){
    // sequence=0 is reserved exclusively for the prebuilt MQTT LWT. A normal
    // event may therefore wait for this short mutex, but may never silently
    // fall back to zero when the mutex is temporarily busy.
    if(xSemaphoreTake(snapshotMutex,portMAX_DELAY)!=pdTRUE)return 1;
    const uint32_t next=++snapshot_.eventSequence;
    xSemaphoreGive(snapshotMutex);
    return next;
}
void AppContext::markBootEventAcknowledged(){bootEventAcked.store(true,std::memory_order_release);}
bool AppContext::bootEventAcknowledged()const{return bootEventAcked.load(std::memory_order_acquire);}
void AppContext::markSystemReady(){systemReadyFlag.store(true,std::memory_order_release);}
bool AppContext::systemReady()const{return systemReadyFlag.load(std::memory_order_acquire);}
bool AppContext::copyConfig(AppConfig& output){if(xSemaphoreTake(configMutex,pdMS_TO_TICKS(20))!=pdTRUE)return false;output=config;xSemaphoreGive(configMutex);return true;}
void AppContext::replaceConfig(const AppConfig& value){if(xSemaphoreTake(configMutex,portMAX_DELAY)!=pdTRUE)return;config=value;configGenerationCounter.fetch_add(1,std::memory_order_release);xSemaphoreGive(configMutex);}
uint32_t AppContext::configGeneration()const{return configGenerationCounter.load(std::memory_order_acquire);}
bool AppContext::copyWifiConfig(WifiConfigRecord& output){if(xSemaphoreTake(wifiConfigMutex,pdMS_TO_TICKS(20))!=pdTRUE)return false;output=wifiConfig;xSemaphoreGive(wifiConfigMutex);return true;}
void AppContext::replaceWifiConfig(const WifiConfigRecord& value){if(xSemaphoreTake(wifiConfigMutex,portMAX_DELAY)!=pdTRUE)return;wifiConfig=value;wifiGenerationCounter.fetch_add(1,std::memory_order_release);xSemaphoreGive(wifiConfigMutex);}
uint32_t AppContext::wifiGeneration()const{return wifiGenerationCounter.load(std::memory_order_acquire);}
