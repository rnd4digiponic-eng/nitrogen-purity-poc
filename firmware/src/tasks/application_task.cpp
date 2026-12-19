#include "tasks/application_task.h"
#include "app/app_context.h"
#include "task_config.h"
#include "tasks/network_task.h"
#include "tasks/ota_task.h"
#include "network/wifi_manager.h"
#include "protocol/command_parser.h"
#include "protocol/command_feedback.h"
#include "protocol/schema_validator.h"
#include "protocol/response_builder.h"
#include "protocol/event_builder.h"
#include "protocol/message_id.h"
#include "protocol/recovery_contract.h"
#include "protocol/error_retry_policy.h"
#include "control/machine_fsm.h"
#include "control/calibration_engine.h"
#include "error_codes.h"
#include "app_version.h"
#include "factory_credentials.h"
#include <Arduino.h>
#include <ArduinoJson.h>
#include <esp_system.h>
#include <esp_ota_ops.h>
#include <esp_heap_caps.h>
#include <cstring>
#include <cstdio>
#include <cmath>
#include <atomic>

namespace {
struct HashEntry{char id[37]{};char name[40]{};CommandPayloadHash hash{};bool used=false;bool terminal=false;};
HashEntry hashes[32]{};
uint8_t nextHashSlot=0;
static_assert(sizeof(hashes)<=6144,"Dedup metadata exceeds 6 KiB");
struct AcceptedReplay { char id[37]{}; uint16_t length=0; char payload[1024]{}; } acceptedReplay;
// ApplicationTask exclusively owns this serialization/replay buffer. Keeping
// the maximum MQTT payload in static RAM avoids putting 4097-byte arrays on
// the FreeRTOS task stack during alarm and response construction.
char applicationScratch[buildcfg::MQTT_MAX_PAYLOAD+1]{};
auto& replayScratch=applicationScratch;
char externalOperationId[37]{};
char queuedControlOperationId[37]{};
OperationType externalOperation=OperationType::None;
char bootPreviousFirmwareVersion[24]{};
char bootPendingOtaCommandId[37]{};
struct AlarmCorrelation{char code[40]{};char alarmId[37]{};bool active=false;};
AlarmCorrelation alarms[4]{};
struct PendingSensorRead{bool used=false;char messageId[37]{};char name[40]{};CommandPayloadHash commandHash{};uint32_t maxAgeMs=0;uint32_t startedMs=0;};
PendingSensorRead pendingSensorReads[2]{};
std::atomic<uint32_t> minimumFreeStackBytes{0};
std::atomic<uint32_t> commandFeedbackQueueDrops{0};
// Boot recovery is handled synchronously by ApplicationTask, so its context
// does not need to enlarge every ControlResult stored in the 16-entry queue.
struct RecoveryResponseContext {
    char previousBootId[37]{};
    char interruptedPhase[24]{};
    char resetReason[24]{};
};
RecoveryResponseContext recoveryContext{};
// A cancel/stop can create two terminal responses in one control cycle. Keep a
// bounded RAM copy when LittleFS is temporarily unable to commit either one.
// ControlTask remains terminalPending until durable storage succeeds.
struct PendingTerminalRetry {
    bool used=false;
    bool dedupSaved=false;
    bool ackControl=false;
    bool clearRecovery=false;
    bool cleanupExternal=false;
    OutboxPriority priority=OutboxPriority::P1Terminal;
    ResponseStatus status=ResponseStatus::Failed;
    uint16_t length=0;
    CommandPayloadHash commandHash{};
    uint32_t lastAttemptMs=0;
    char messageId[37]{};
    char name[40]{};
    char payload[buildcfg::MQTT_MAX_PAYLOAD+1]{};
};
PendingTerminalRetry pendingTerminals[2]{};

HashEntry* findEntry(const char*id){for(auto&e:hashes)if(e.used&&std::strcmp(e.id,id)==0)return &e;return nullptr;}
void rememberHash(const ParsedCommand&c,const CommandPayloadHash& hash){
    if(findEntry(c.messageId))return;
    for(uint8_t attempt=0;attempt<32;++attempt){
        auto&entry=hashes[nextHashSlot];nextHashSlot=(nextHashSlot+1)%32;
        if(entry.used&&!entry.terminal)continue;
        entry={};std::strncpy(entry.id,c.messageId,36);std::strncpy(entry.name,c.name,39);entry.hash=hash;entry.used=true;return;
    }
    app.storageFaultLatched=true;
}
CommandPayloadHash findHash(const char*id){for(const auto&e:hashes)if(e.used&&std::strcmp(e.id,id)==0)return e.hash;return {};}
void forgetHash(const char*id){if(std::strcmp(queuedControlOperationId,id)==0)queuedControlOperationId[0]='\0';if(auto*entry=findEntry(id))entry->terminal=true;if(std::strcmp(acceptedReplay.id,id)==0)acceptedReplay={};}
bool isMutating(CommandType t){return !SchemaValidator::isReadOnly(t)&&!SchemaValidator::isSafeStop(t);}
bool busy(){RuntimeSnapshot s{};app.copySnapshot(s);return queuedControlOperationId[0]||externalOperation!=OperationType::None||s.operation.type!=OperationType::None;}
void urgentNtp(){uint8_t value=1;xQueueOverwrite(app.ntpRequestQueue,&value);}

const char* resetReasonName(){
    switch(esp_reset_reason()){
        case ESP_RST_POWERON:return "power_on";
        case ESP_RST_SW:return "software_restart";
        case ESP_RST_PANIC:return "panic";
        case ESP_RST_INT_WDT:
        case ESP_RST_TASK_WDT:
        case ESP_RST_WDT:return "watchdog";
        case ESP_RST_BROWNOUT:return "brownout";
        case ESP_RST_DEEPSLEEP:return "deep_sleep";
        default:return "unknown";
    }
}

void pollLwtBuildRequests(){
    LwtBuildRequest request{};
    if(xQueueReceive(app.lwtBuildRequestQueue,&request,0)!=pdTRUE)return;
    LwtPayload output{};
    output.connectionSequence=request.connectionSequence;
    char messageId[37]{};
    MessageId::generate(messageId);
    EventBuilder builder;
    JsonObject data=builder.begin(messageId,"device.connection",nullptr,false,
                                  request.registeredUptimeMs,app.bootId,0,
                                  request.connectionSequence);
    data["status"]="offline";
    data["reason"]="mqtt_lwt";
    output.length=static_cast<uint16_t>(builder.serialize(output.json,sizeof(output.json)));
    if(output.length==0){
        Serial.println("LWT_BUILD_FAILED");
        app.storageFaultLatched=true;
    }
    xQueueOverwrite(app.lwtPayloadQueue,&output);
}

bool buildRequestedEvent(const EventRequest& request){
    if(uxQueueSpacesAvailable(app.outboundQueue)==0)return false;
    const int index=app.acquireOutbound();
    if(index<0)return false;
    char messageId[37]{};
    MessageId::generate(messageId);
    char occurredAt[30]{};
    const uint32_t now=millis();
    const bool timeValid=networkTimeSync().formatAtUptime(occurredAt,now,request.occurredUptimeMs);
    EventBuilder builder;
    const uint32_t sequence=app.nextEventSequence();
    const char*name="";
    switch(request.type){
        case EventRequestType::WifiConnected:name="wifi.connected";break;
        case EventRequestType::WifiDisconnected:name="wifi.disconnected";break;
        case EventRequestType::MqttDisconnected:name="mqtt.disconnected";break;
        case EventRequestType::MqttConnected:name="mqtt.connected";break;
        case EventRequestType::DeviceOnline:name="device.connection";break;
        case EventRequestType::DeviceBooted:name="device.booted";break;
        case EventRequestType::OtaProgress:name="firmware.update.progress";break;
        case EventRequestType::OtaDownloaded:name="firmware.update.downloaded";break;
    }
    JsonObject data=builder.begin(messageId,name,timeValid?occurredAt:nullptr,timeValid,
                                  request.occurredUptimeMs,app.bootId,sequence,
                                  request.connectionSequence);
    uint8_t qos=1;
    bool retained=false;
    bool retryInRam=false;
    bool bootEvent=false;
    switch(request.type){
        case EventRequestType::WifiConnected:
            data["slot"]=request.slot;data["ssid"]=request.ssid;
            data["rssi_dbm"]=request.signedValue;data["ip_address"]=request.ipAddress;
            break;
        case EventRequestType::WifiDisconnected:
            data["slot"]=request.slot;data["reason"]=request.reason;
            data["retry_in_ms"]=request.valueA;
            break;
        case EventRequestType::MqttDisconnected:
            data["reason"]=request.reason;data["offline_duration_ms"]=request.valueA;
            break;
        case EventRequestType::MqttConnected:
            data["session_present"]=request.flag;data["active_wifi_slot"]=request.slot;
            break;
        case EventRequestType::DeviceOnline:
            data["status"]="online";data["reason"]="mqtt_connected";retained=true;
            break;
        case EventRequestType::DeviceBooted:
            data["reset_reason"]=resetReasonName();data["firmware_version"]=FIRMWARE_VERSION;
            if(bootPreviousFirmwareVersion[0])data["previous_firmware_version"]=bootPreviousFirmwareVersion;
            else data["previous_firmware_version"]=nullptr;
            data["self_test_passed"]=!app.storageFaultLatched.load()&&!app.solenoid.isOpen();
            if(bootPendingOtaCommandId[0])data["pending_ota_command_id"]=bootPendingOtaCommandId;
            else data["pending_ota_command_id"]=nullptr;
            retryInRam=true;bootEvent=true;
            break;
        case EventRequestType::OtaProgress:
            data["command_id"]=request.commandId;data["firmware_id"]=request.entityId;
            data["downloaded_bytes"]=request.valueA;data["total_bytes"]=request.valueB;
            data["percent"]=request.percent;qos=0;
            break;
        case EventRequestType::OtaDownloaded:
            data["command_id"]=request.commandId;data["firmware_id"]=request.entityId;
            data["sha256_verified"]=true;data["reboot_in_ms"]=request.valueA;
            break;
    }
    char*buffer=app.outboundBuffer(index);
    const size_t length=builder.serialize(buffer,buildcfg::MQTT_MAX_PAYLOAD+1);
    if(length==0){app.releaseOutbound(index);Serial.println("EVENT_BUILD_FAILED");return false;}
    OutboundMqttMessage message{};
    message.poolIndex=static_cast<uint8_t>(index);message.length=static_cast<uint16_t>(length);
    message.kind=TopicKind::Event;message.qos=qos;message.retained=retained;
    std::strncpy(message.messageId,messageId,36);
    message.retryInRam=retryInRam;message.bootEvent=bootEvent;
    if(xQueueSend(app.outboundQueue,&message,0)!=pdTRUE){app.releaseOutbound(index);return false;}
    return true;
}

void pollEventRequests(){
    EventRequest request{};
    if(xQueuePeek(app.eventRequestQueue,&request,0)!=pdTRUE)return;
    if(!buildRequestedEvent(request))return;
    EventRequest consumed{};
    xQueueReceive(app.eventRequestQueue,&consumed,0);
}

bool enqueueOutbound(TopicKind kind,const char*payload,size_t length,uint8_t qos,bool retained,bool mandatory,OutboxPriority priority=OutboxPriority::P1Terminal,const char*messageId=nullptr){
    OutboundMqttMessage meta{};meta.length=static_cast<uint16_t>(length);meta.kind=kind;meta.qos=qos;meta.retained=retained;meta.mandatory=mandatory;if(messageId)std::strncpy(meta.messageId,messageId,36);
    if(mandatory)return app.outboxStore.enqueue(priority,meta,payload);
    const int index=app.acquireOutbound();if(index<0)return false;std::memcpy(app.outboundBuffer(index),payload,length);app.outboundBuffer(index)[length]='\0';meta.poolIndex=static_cast<uint8_t>(index);if(xQueueSend(app.outboundQueue,&meta,0)!=pdTRUE){app.releaseOutbound(index);return false;}return true;
}

size_t beginResponse(ResponseBuilder&builder,const char*id,const char*name,ResponseStatus status,JsonObject&data){char at[30];const bool valid=networkTimeSync().formatNow(at,millis());data=builder.begin(id,name,status,at,valid,millis(),app.bootId);return 0;}
void acknowledgeTerminal(const char*id){ControlCommand ack{};ack.action=ControlAction::TerminalPersisted;std::strncpy(ack.targetOperationId,id,36);xQueueSend(app.controlCommandQueue,&ack,pdMS_TO_TICKS(20));}
bool storePendingTerminal(const char*id,const char*name,const CommandPayloadHash& commandHash,const char*payload,size_t length,bool dedupSaved,bool ackControl,bool clearRecovery,bool cleanupExternal,OutboxPriority priority,ResponseStatus status){
    for(auto&pending:pendingTerminals){
        if(pending.used&&std::strcmp(pending.messageId,id)==0)return true;
        if(pending.used)continue;
        pending.used=true;pending.dedupSaved=dedupSaved;pending.ackControl=ackControl;pending.clearRecovery=clearRecovery;pending.cleanupExternal=cleanupExternal;pending.priority=priority;pending.status=status;pending.length=static_cast<uint16_t>(length);pending.commandHash=commandHash;pending.lastAttemptMs=millis();std::strncpy(pending.messageId,id,36);std::strncpy(pending.name,name,39);std::memcpy(pending.payload,payload,length);pending.payload[length]='\0';return true;
    }
    return false;
}
bool finishResponse(ResponseBuilder&builder,const char*id,const char*name,ResponseStatus status,const CommandPayloadHash& commandHash,bool ackControl,OutboxPriority priority=OutboxPriority::P1Terminal,bool clearRecovery=false,bool cleanupExternal=false){
    char*payload=applicationScratch;const size_t len=builder.serialize(payload,buildcfg::MQTT_MAX_PAYLOAD+1);if(len==0)return false;const bool terminal=status!=ResponseStatus::Accepted;if(!terminal){if(len>=sizeof(acceptedReplay.payload)){app.storageFaultLatched=true;return false;}std::strncpy(acceptedReplay.id,id,36);std::memcpy(acceptedReplay.payload,payload,len+1);acceptedReplay.length=len;return enqueueOutbound(TopicKind::Response,payload,len,1,false,false,priority);}
    bool dedupSaved=app.dedupStore.saveTerminal(id,name,commandHash,payload,len,status);
    if(dedupSaved&&enqueueOutbound(TopicKind::Response,payload,len,1,false,true,priority,id)){if(ackControl)acknowledgeTerminal(id);forgetHash(id);return true;}
    // Never acknowledge ControlTask merely because serialization succeeded.
    // Retaining the immutable payload makes every retry byte-identical.
    storePendingTerminal(id,name,commandHash,payload,len,dedupSaved,ackControl,clearRecovery,cleanupExternal,priority,status);app.storageFaultLatched=true;
    return false;
}
void pollPendingTerminals(){
    const uint32_t now=millis();
    for(auto&pending:pendingTerminals){
        if(!pending.used||static_cast<uint32_t>(now-pending.lastAttemptMs)<1000U)continue;
        pending.lastAttemptMs=now;
        if(!pending.dedupSaved)pending.dedupSaved=app.dedupStore.saveTerminal(pending.messageId,pending.name,pending.commandHash,pending.payload,pending.length,pending.status);
        if(!pending.dedupSaved||!enqueueOutbound(TopicKind::Response,pending.payload,pending.length,1,false,true,pending.priority,pending.messageId))continue;
        if(pending.ackControl)acknowledgeTerminal(pending.messageId);
        if(pending.clearRecovery&&!app.runtimeStore.clearOperation())app.storageFaultLatched=true;
        if(pending.cleanupExternal&&std::strcmp(externalOperationId,pending.messageId)==0){if(!app.runtimeStore.clearOperation())app.storageFaultLatched=true;externalOperation=OperationType::None;externalOperationId[0]='\0';}
        forgetHash(pending.messageId);pending={};
    }
}
void addCommandErrorDetails(ResponseBuilder& builder,const ParsedCommand& c,const char* code,
                            const char* errorField=nullptr){
    JsonObject details=builder.errorDetails();
    const uint32_t now=millis();
    if(std::strcmp(code,errors::SCHEMA_VALIDATION_FAILED)==0){
        details["field"]=(errorField&&errorField[0])?errorField:"data";
        return;
    }
    if(std::strcmp(code,errors::COMMAND_EXPIRED)==0){
        details["issued_at"]=c.issuedAt;
        details["expires_at"]=c.expiresAt;
        char deviceNow[30]{};
        if(networkTimeSync().formatNow(deviceNow,now))details["device_now"]=deviceNow;
        else details["device_now"]=nullptr;
        return;
    }
    if(std::strcmp(code,errors::COMMAND_ISSUED_IN_FUTURE)==0){
        details["issued_at"]=c.issuedAt;
        char deviceNow[30]{};
        if(networkTimeSync().formatNow(deviceNow,now))details["device_now"]=deviceNow;
        else details["device_now"]=nullptr;
        details["clock_skew_tolerance_ms"]=app.config.time.command_clock_skew_tolerance_ms;
        details["urgent_ntp_sync_requested"]=true;
        return;
    }
    if(std::strcmp(code,errors::TIME_NOT_VALID)==0){
        details["urgent_ntp_sync_requested"]=true;
        details["command_reprocess"]=false;
        return;
    }
    if(std::strcmp(code,errors::CONFIG_REVISION_CONFLICT)==0){
        details["expected_revision"]=c.expectedRevision;
        details["current_revision"]=app.config.revision;
        return;
    }
    if(std::strcmp(code,"WIFI_REVISION_CONFLICT")==0){
        WifiConfigRecord wifiConfig{};
        details["expected_revision"]=c.expectedRevision;
        if(app.copyWifiConfig(wifiConfig))details["current_revision"]=wifiConfig.revision;
        else details["current_revision"]=nullptr;
        return;
    }
    if(std::strcmp(code,errors::CALIBRATION_IDLE_TIME_NOT_MET)==0){
        RuntimeRecord record{};
        const bool loaded=app.runtimeStore.load(record);
        details["required_idle_hours"]=app.config.calibration.min_idle_hours;
        details["last_measurement_available"]=loaded&&record.lastMeasurementId[0]!='\0';
        return;
    }
    RuntimeSnapshot snapshot{};app.copySnapshot(snapshot);
    details["current_fsm"]=MachineFsm::name(snapshot.state);
}
void simpleError(const ParsedCommand&c,const CommandPayloadHash& hash,const char*code,
                 const char*message,bool retryable,ResponseStatus status=ResponseStatus::Rejected,
                 bool preserveOriginal=false,const char*errorField=nullptr){
    ResponseBuilder builder;JsonObject data;
    beginResponse(builder,c.messageId,c.name,status,data);
    builder.setError(code,message,retryable);
    addCommandErrorDetails(builder,c,code,errorField);
    // An ID conflict is a rejection of this incoming packet, not a replacement
    // of the original command's immutable lifecycle.
    if(preserveOriginal||std::strcmp(code,errors::OUTBOX_FULL)==0||!app.outboxStore.admissionAvailable()){
        char*payload=applicationScratch;
        const size_t length=builder.serialize(payload,buildcfg::MQTT_MAX_PAYLOAD+1);
        if(length)enqueueOutbound(TopicKind::Response,payload,length,1,false,false);
        if(!preserveOriginal){rememberHash(c,hash);forgetHash(c.messageId);}
        return;
    }
    rememberHash(c,hash);
    finishResponse(builder,c.messageId,c.name,status,hash,false);
}
void commandBuzzer(CommandFeedback feedback){
    if(feedback==CommandFeedback::None)return;
    const bool valid=feedback==CommandFeedback::Valid;
    BuzzerRequest request{valid?BuzzerPattern::CommandValid:BuzzerPattern::InvalidCommand,
                          static_cast<uint8_t>(valid?10:70)};
    if(xQueueSend(app.buzzerQueue,&request,0)!=pdTRUE)
        commandFeedbackQueueDrops.fetch_add(1,std::memory_order_relaxed);
}

void showTerminalNotice(const ControlResult&result,ResponseStatus status,float previousCalibrationFactor){
    DisplayNotice notice{};notice.startedUptimeMs=millis();notice.durationMs=5000;
    if(std::strcmp(result.name,"measurement.start")==0){
        notice.type=status==ResponseStatus::Completed?DisplayNoticeType::MeasurementDone:DisplayNoticeType::MeasurementFailed;
        notice.sample=result.sample;notice.stability=result.stability;
        notice.operationDurationMs=result.durationMs;notice.sampleCount=result.sampleCount;
        notice.nitrogenPercent=result.nitrogenPercent;
    }else if(std::strcmp(result.name,"calibration.auto.start")==0){
        notice.type=status==ResponseStatus::Completed?DisplayNoticeType::CalibrationDone:DisplayNoticeType::OperationFailed;
        notice.previousFactor=previousCalibrationFactor;notice.newFactor=result.calibrationFactor;
    }else return;
    if(status!=ResponseStatus::Completed)
        std::strncpy(notice.code,result.code[0]?result.code:"OPERATION_FAILED",sizeof(notice.code)-1);
    app.setDisplayNotice(notice);
}

bool sendControl(const ParsedCommand&c,ControlAction action,float age=0.0F){
    ControlCommand cc{};cc.action=action;
    std::strncpy(cc.messageId,c.messageId,36);std::strncpy(cc.name,c.name,39);
    std::strncpy(cc.targetOperationId,c.targetOperationId,36);std::strncpy(cc.reason,c.reason,119);
    cc.timeoutMs=c.timeoutMs?c.timeoutMs:c.rebootDelayMs;cc.intervalMs=c.intervalMs;
    cc.durationMs=c.durationMs;cc.maxSamples=c.maxSamples;cc.emitSamples=c.emitSamples;
    cc.faultResetMask=c.faultResetMask;cc.targetOxygenPercent=c.targetOxygenPercent;
    cc.lastMeasurementAgeHours=age;cc.commandHash=findHash(c.messageId);
    const bool reserve=action!=ControlAction::CancelMeasurement&&action!=ControlAction::StopStream;
    if(reserve)std::strncpy(queuedControlOperationId,c.messageId,36);
    if(xQueueSend(app.controlCommandQueue,&cc,0)==pdTRUE)return true;
    if(reserve)queuedControlOperationId[0]='\0';
    return false;
}

bool calibrationIdleEligible(float&ageHours){RuntimeRecord record{};if(!app.runtimeStore.load(record)||record.lastMeasurementId[0]=='\0'||record.lastMeasurementBootId[0]=='\0')return false;const uint64_t requiredMs=static_cast<uint64_t>(app.config.calibration.min_idle_hours)*3600000ULL;const uint32_t nowMs=millis();if(std::strcmp(record.lastMeasurementBootId,app.bootId)==0){const uint32_t ageMs=static_cast<uint32_t>(nowMs-record.lastMeasurementUptimeMs);ageHours=static_cast<float>(ageMs)/3600000.0F;return static_cast<uint64_t>(ageMs)>=requiredMs;}if(!record.lastMeasurementTimeValid||!networkTimeSync().valid(nowMs))return false;time_t measured=0;if(!TimeSync::parseUtc(record.lastMeasurementAt,measured))return false;const time_t now=time(nullptr);if(now<measured)return false;const uint64_t ageSeconds=static_cast<uint64_t>(now-measured);ageHours=static_cast<float>(ageSeconds)/3600.0F;return ageSeconds>=static_cast<uint64_t>(app.config.calibration.min_idle_hours)*3600ULL;}

void fillSensor(JsonObject data,const SensorSample&s){data["oxygen_raw_percent"]=s.oxygenRawPercent;data["calibration_factor"]=app.config.calibration.factor;data["oxygen_calibrated_percent"]=s.oxygenCalibratedPercent;data["pp_o2_mbar"]=s.ppO2Mbar;data["pressure_mbar"]=s.pressureMbar;data["temperature_celsius"]=s.temperatureCelsius;data["sensor_status"]="0000";}
const char* operationName(OperationType type){switch(type){case OperationType::Measurement:return "measurement";case OperationType::Stream:return "stream";case OperationType::CalibrationAuto:return "calibration_auto";case OperationType::WifiUpdate:return "wifi_update";case OperationType::Ota:return "ota";case OperationType::Restart:return "restart";default:return nullptr;}}
void completePing(const ParsedCommand&c,const CommandPayloadHash& hash){ResponseBuilder b;JsonObject d;beginResponse(b,c.messageId,c.name,ResponseStatus::Completed,d);d["pong"]=true;d["processing_ms"]=1;finishResponse(b,c.messageId,c.name,ResponseStatus::Completed,hash,false);}
void completeSnapshot(const ParsedCommand&c,const CommandPayloadHash& hash){
    RuntimeSnapshot s{};app.copySnapshot(s);RuntimeRecord runtime{};const bool runtimeValid=app.runtimeStore.load(runtime);
    const uint16_t mask=c.sectionMask?c.sectionMask:snapshotsection::All;
    ResponseBuilder b;JsonObject d;beginResponse(b,c.messageId,c.name,ResponseStatus::Completed,d);
    if(mask&snapshotsection::Identity)d["identity"]["hardware_id"]=app.hardwareId;
    if(mask&snapshotsection::Connectivity){JsonObject x=d["connectivity"].to<JsonObject>();x["wifi_status"]=s.wifiConnected?"connected":"disconnected";x["active_profile"]=s.activeWifiSlot;x["ssid"]=s.activeWifiSsid;x["rssi_dbm"]=s.rssiDbm;x["mqtt_status"]=s.mqttConnected?"connected":"disconnected";x["connection_seq"]=s.connectionSequence;}
    if(mask&snapshotsection::Fsm){JsonObject x=d["fsm"].to<JsonObject>();x["state"]=MachineFsm::name(s.state);x["solenoid_open"]=s.solenoidOpen;if(s.operation.type==OperationType::None){x["active_operation_type"]=nullptr;x["active_operation_id"]=nullptr;}else{x["active_operation_type"]=operationName(s.operation.type);x["active_operation_id"]=s.operation.messageId;}}
    if(mask&snapshotsection::Sensor){JsonObject x=d["sensor"].to<JsonObject>();if(s.sensor.valid){fillSensor(x,s.sensor);x["age_ms"]=static_cast<uint32_t>(millis()-s.sensor.capturedUptimeMs);}else{x["valid"]=false;x["age_ms"]=nullptr;}}
    if(mask&snapshotsection::LastMeasurement){if(runtimeValid&&runtime.lastMeasurementId[0]){JsonObject x=d["last_measurement"].to<JsonObject>();x["measurement_id"]=runtime.lastMeasurementId;if(runtime.lastMeasurementTimeValid)x["completed_at"]=runtime.lastMeasurementAt;else x["completed_at"]=nullptr;x["nitrogen_percent_calculated"]=runtime.lastMeasurementNitrogenPercent;x["quality"]=runtime.lastMeasurementQuality[0]?runtime.lastMeasurementQuality:"stable";}else d["last_measurement"]=nullptr;}
    if(mask&snapshotsection::Calibration){JsonObject x=d["calibration"].to<JsonObject>();x["factor"]=app.config.calibration.factor;x["method"]=app.calibration.method==CalibrationMethod::Auto?"auto":(app.calibration.method==CalibrationMethod::Manual?"manual":"factory");if(app.calibration.updatedAt[0])x["updated_at"]=app.calibration.updatedAt;else x["updated_at"]=nullptr;}
    if(mask&snapshotsection::Config){JsonObject x=d["config"]["pressure"].to<JsonObject>();x["warning_mbar"]=app.config.pressure.pressure_warning_mbar;x["trip_mbar"]=app.config.pressure.pressure_trip_mbar;x["clear_mbar"]=app.config.pressure.pressure_clear_mbar;x["trip_consecutive_samples"]=app.config.pressure.pressure_trip_consecutive_samples;x["clear_duration_ms"]=app.config.pressure.pressure_clear_duration_ms;}
    if(mask&snapshotsection::Firmware){JsonObject x=d["firmware"].to<JsonObject>();x["version"]=FIRMWARE_VERSION;x["ota_state"]=runtimeValid&&runtime.phase!=PendingPhase::None?"pending":"idle";}
    if(mask&snapshotsection::Memory){JsonObject x=d["memory"].to<JsonObject>();x["free_heap_bytes"]=ESP.getFreeHeap();x["minimum_free_heap_bytes"]=ESP.getMinFreeHeap();x["largest_free_block_bytes"]=heap_caps_get_largest_free_block(MALLOC_CAP_8BIT);x["outbox_count"]=app.outboxStore.count();}
    if(mask&snapshotsection::Faults){JsonArray faults=d["faults"]["active"].to<JsonArray>();if(s.pressureFaultLatched){JsonObject f=faults.add<JsonObject>();f["code"]=s.pressureFaultCode[0]?s.pressureFaultCode:errors::PRESSURE_OVER_LIMIT;f["severity"]="critical";f["latched"]=true;f["reset_eligible"]=s.pressureResetEligible;f["raised_uptime_ms"]=runtimeValid?runtime.tripUptimeMs:0;JsonObject details=f["details"].to<JsonObject>();details["pressure_mbar"]=runtimeValid?runtime.tripPressureMbar:s.sensor.pressureMbar;details["warning_mbar"]=app.config.pressure.pressure_warning_mbar;details["trip_mbar"]=app.config.pressure.pressure_trip_mbar;details["clear_mbar"]=app.config.pressure.pressure_clear_mbar;details["safe_duration_ms"]=s.pressureSafeDurationMs;details["required_duration_ms"]=app.config.pressure.pressure_clear_duration_ms;details["solenoid_open"]=s.solenoidOpen;}if(s.sensorFaultLatched){JsonObject f=faults.add<JsonObject>();f["code"]=errors::SENSOR_FRAME_TIMEOUT;f["severity"]="error";f["latched"]=true;f["reset_eligible"]=s.sensor.valid&&static_cast<uint32_t>(millis()-s.sensor.capturedUptimeMs)<=app.config.sensor.max_frame_age_ms;f["raised_uptime_ms"]=0;f["details"]["frame_timeout_ms"]=app.config.sensor.frame_timeout_ms;}}
    finishResponse(b,c.messageId,c.name,ResponseStatus::Completed,hash,false);
}
void respondSensorRead(const char*id,const char*name,const CommandPayloadHash& hash,const SensorSample&sample){ResponseBuilder b;JsonObject d;beginResponse(b,id,name,ResponseStatus::Completed,d);char at[30];if(networkTimeSync().formatNow(at,millis()))d["sampled_at"]=at;else d["sampled_at"]=nullptr;d["age_ms"]=static_cast<uint32_t>(millis()-sample.capturedUptimeMs);fillSensor(d,sample);finishResponse(b,id,name,ResponseStatus::Completed,hash,false);}
void completeSensorRead(const ParsedCommand&c,const CommandPayloadHash& hash){RuntimeSnapshot s{};app.copySnapshot(s);if(s.sensor.valid&&static_cast<uint32_t>(millis()-s.sensor.capturedUptimeMs)<=c.maxAgeMs){respondSensorRead(c.messageId,c.name,hash,s.sensor);return;}for(auto&pending:pendingSensorReads){if(pending.used&&std::strcmp(pending.messageId,c.messageId)==0)return;}for(auto&pending:pendingSensorReads)if(!pending.used){pending.used=true;std::strncpy(pending.messageId,c.messageId,36);std::strncpy(pending.name,c.name,39);pending.commandHash=hash;pending.maxAgeMs=c.maxAgeMs;pending.startedMs=millis();return;}simpleError(c,hash,errors::DEVICE_BUSY,"Batas pending sensor.read tercapai.",true);}

void pollSensorReads(){RuntimeSnapshot snapshot{};app.copySnapshot(snapshot);const uint32_t now=millis();for(auto&pending:pendingSensorReads){if(!pending.used)continue;if(snapshot.sensor.valid&&static_cast<uint32_t>(now-snapshot.sensor.capturedUptimeMs)<=pending.maxAgeMs){respondSensorRead(pending.messageId,pending.name,pending.commandHash,snapshot.sensor);pending={};continue;}if(static_cast<uint32_t>(now-pending.startedMs)>=app.config.sensor.read_timeout_ms){ParsedCommand command{};std::strncpy(command.messageId,pending.messageId,36);std::strncpy(command.name,pending.name,39);simpleError(command,pending.commandHash,errors::SENSOR_FRAME_TIMEOUT,"Tidak ada frame baru sebelum sensor.read_timeout_ms.",true,ResponseStatus::Failed);pending={};}}}
void completeConfigRead(const ParsedCommand&c,const CommandPayloadHash& hash){ResponseBuilder b;JsonObject d;beginResponse(b,c.messageId,c.name,ResponseStatus::Completed,d);const uint16_t mask=c.sectionMask?c.sectionMask:configsection::All;d["config_revision"]=app.config.revision;if(mask&configsection::Measurement){JsonObject x=d["measurement"].to<JsonObject>();x["default_timeout_ms"]=app.config.measurement.default_timeout_ms;x["other_gases_percent"]=app.config.measurement.other_gases_percent;x["sample_event_interval_ms"]=app.config.measurement.sample_event_interval_ms;}if(mask&configsection::Stability){JsonObject x=d["stability"].to<JsonObject>();x["window_samples"]=app.config.stability.window_samples;x["min_stable_duration_ms"]=app.config.stability.min_stable_duration_ms;x["max_range_percent"]=app.config.stability.max_range_percent;x["max_stddev_percent"]=app.config.stability.max_stddev_percent;x["max_abs_slope_percent_per_s"]=app.config.stability.max_abs_slope_percent_per_s;}if(mask&configsection::Calibration){JsonObject x=d["calibration"].to<JsonObject>();x["factor"]=app.config.calibration.factor;x["method"]=app.calibration.method==CalibrationMethod::Auto?"auto":(app.calibration.method==CalibrationMethod::Manual?"manual":"factory");x["min_idle_hours"]=app.config.calibration.min_idle_hours;x["ambient_min_percent"]=app.config.calibration.ambient_min_percent;x["ambient_max_percent"]=app.config.calibration.ambient_max_percent;x["auto_timeout_ms"]=app.config.calibration.auto_timeout_ms;}if(mask&configsection::Sensor){JsonObject x=d["sensor"].to<JsonObject>();x["max_frame_age_ms"]=app.config.sensor.max_frame_age_ms;x["frame_timeout_ms"]=app.config.sensor.frame_timeout_ms;x["read_timeout_ms"]=app.config.sensor.read_timeout_ms;}if(mask&configsection::Pressure){JsonObject x=d["pressure"].to<JsonObject>();x["warning_mbar"]=app.config.pressure.pressure_warning_mbar;x["trip_mbar"]=app.config.pressure.pressure_trip_mbar;x["clear_mbar"]=app.config.pressure.pressure_clear_mbar;x["trip_consecutive_samples"]=app.config.pressure.pressure_trip_consecutive_samples;x["clear_duration_ms"]=app.config.pressure.pressure_clear_duration_ms;}if(mask&configsection::Buzzer)d["buzzer"]["enabled"]=app.config.buzzer_enabled;if(mask&configsection::Time){JsonObject x=d["time"].to<JsonObject>();x["ntp_resync_hours"]=app.config.time.ntp_resync_hours;x["ntp_sync_timeout_ms"]=app.config.time.ntp_sync_timeout_ms;x["ntp_max_valid_age_hours"]=app.config.time.ntp_max_valid_age_hours;x["ntp_urgent_cooldown_ms"]=app.config.time.ntp_urgent_cooldown_ms;x["ntp_recent_sync_guard_ms"]=app.config.time.ntp_recent_sync_guard_ms;x["command_clock_skew_tolerance_ms"]=app.config.time.command_clock_skew_tolerance_ms;}if(mask&configsection::Mqtt)d["mqtt"]["keepalive_seconds"]=app.config.mqtt_keepalive_seconds;finishResponse(b,c.messageId,c.name,ResponseStatus::Completed,hash,false);}
void completeWifiRead(const ParsedCommand&c,const CommandPayloadHash& hash){ResponseBuilder b;JsonObject d;beginResponse(b,c.messageId,c.name,ResponseStatus::Completed,d);RuntimeSnapshot s{};app.copySnapshot(s);WifiConfigRecord wifiConfig{};if(!app.copyWifiConfig(wifiConfig)){simpleError(c,hash,"INTERNAL_ERROR","Snapshot konfigurasi Wi-Fi tidak tersedia.",true);return;}d["wifi_revision"]=wifiConfig.revision;d["active_slot"]=s.activeWifiSlot;JsonArray profiles=d["profiles"].to<JsonArray>();auto add=[&](const WifiProfile&p){JsonObject x=profiles.add<JsonObject>();x["slot"]=WifiManager::slotName(p.slot);x["enabled"]=p.enabled;x["ssid"]=p.ssid;x["password"]=p.password;x["priority"]=p.priority;x["immutable"]=p.immutable;};add(wifiConfig.primary);add(wifiConfig.backup);WifiProfile factory{};factory.slot=WifiSlot::Factory;factory.enabled=true;factory.priority=3;factory.immutable=true;std::strncpy(factory.ssid,FACTORY_WIFI_SSID,32);std::strncpy(factory.password,FACTORY_WIFI_PASSWORD,64);add(factory);finishResponse(b,c.messageId,c.name,ResponseStatus::Completed,hash,false);}

bool applyConfig(const char*payload,AppConfig&candidate,JsonArray&paths,bool&pressureChanged){JsonDocument doc;if(deserializeJson(doc,payload))return false;for(JsonObjectConst change:doc["data"]["changes"].as<JsonArrayConst>()){const char*path=change["path"];if(!path||std::strlen(path)>47)return false;for(JsonVariant existing:paths)if(std::strcmp(existing.as<const char*>(),path)==0)return false;JsonVariantConst value=change["value"];if(std::strcmp(path,"measurement.default_timeout_ms")==0&&value.is<uint32_t>())candidate.measurement.default_timeout_ms=value;else if(std::strcmp(path,"measurement.other_gases_percent")==0&&value.is<float>())candidate.measurement.other_gases_percent=value;else if(std::strcmp(path,"measurement.sample_event_interval_ms")==0&&value.is<uint32_t>())candidate.measurement.sample_event_interval_ms=value;else if(std::strcmp(path,"stability.window_samples")==0&&value.is<uint8_t>())candidate.stability.window_samples=value;else if(std::strcmp(path,"stability.min_stable_duration_ms")==0&&value.is<uint32_t>())candidate.stability.min_stable_duration_ms=value;else if(std::strcmp(path,"stability.max_range_percent")==0&&value.is<float>())candidate.stability.max_range_percent=value;else if(std::strcmp(path,"stability.max_stddev_percent")==0&&value.is<float>())candidate.stability.max_stddev_percent=value;else if(std::strcmp(path,"stability.max_abs_slope_percent_per_s")==0&&value.is<float>())candidate.stability.max_abs_slope_percent_per_s=value;else if(std::strcmp(path,"calibration.min_idle_hours")==0&&value.is<uint16_t>())candidate.calibration.min_idle_hours=value;else if(std::strcmp(path,"calibration.ambient_min_percent")==0&&value.is<float>())candidate.calibration.ambient_min_percent=value;else if(std::strcmp(path,"calibration.ambient_max_percent")==0&&value.is<float>())candidate.calibration.ambient_max_percent=value;else if(std::strcmp(path,"calibration.auto_timeout_ms")==0&&value.is<uint32_t>())candidate.calibration.auto_timeout_ms=value;else if(std::strcmp(path,"sensor.max_frame_age_ms")==0&&value.is<uint32_t>())candidate.sensor.max_frame_age_ms=value;else if(std::strcmp(path,"sensor.frame_timeout_ms")==0&&value.is<uint32_t>())candidate.sensor.frame_timeout_ms=value;else if(std::strcmp(path,"sensor.read_timeout_ms")==0&&value.is<uint32_t>())candidate.sensor.read_timeout_ms=value;else if(std::strcmp(path,"pressure.warning_mbar")==0&&value.is<uint16_t>()){candidate.pressure.pressure_warning_mbar=value;pressureChanged=true;}else if(std::strcmp(path,"pressure.trip_mbar")==0&&value.is<uint16_t>()){candidate.pressure.pressure_trip_mbar=value;pressureChanged=true;}else if(std::strcmp(path,"pressure.clear_mbar")==0&&value.is<uint16_t>()){candidate.pressure.pressure_clear_mbar=value;pressureChanged=true;}else if(std::strcmp(path,"pressure.trip_consecutive_samples")==0&&value.is<uint8_t>()){candidate.pressure.pressure_trip_consecutive_samples=value;pressureChanged=true;}else if(std::strcmp(path,"pressure.clear_duration_ms")==0&&value.is<uint32_t>()){candidate.pressure.pressure_clear_duration_ms=value;pressureChanged=true;}else if(std::strcmp(path,"buzzer.enabled")==0&&value.is<bool>())candidate.buzzer_enabled=value;else if(std::strcmp(path,"time.ntp_resync_hours")==0&&value.is<uint16_t>())candidate.time.ntp_resync_hours=value;else if(std::strcmp(path,"time.ntp_sync_timeout_ms")==0&&value.is<uint32_t>())candidate.time.ntp_sync_timeout_ms=value;else if(std::strcmp(path,"time.ntp_max_valid_age_hours")==0&&value.is<uint16_t>())candidate.time.ntp_max_valid_age_hours=value;else if(std::strcmp(path,"time.ntp_urgent_cooldown_ms")==0&&value.is<uint32_t>())candidate.time.ntp_urgent_cooldown_ms=value;else if(std::strcmp(path,"time.ntp_recent_sync_guard_ms")==0&&value.is<uint32_t>())candidate.time.ntp_recent_sync_guard_ms=value;else if(std::strcmp(path,"time.command_clock_skew_tolerance_ms")==0&&value.is<uint32_t>())candidate.time.command_clock_skew_tolerance_ms=value;else if(std::strcmp(path,"mqtt.keepalive_seconds")==0&&value.is<uint16_t>())candidate.mqtt_keepalive_seconds=value;else return false;paths.add(path);}const auto&s=candidate.stability;const auto&cal=candidate.calibration;const auto&sensor=candidate.sensor;const auto&t=candidate.time;return validPressureConfig(candidate.pressure)&&candidate.measurement.default_timeout_ms>=10000&&candidate.measurement.default_timeout_ms<=600000&&candidate.measurement.other_gases_percent>=0.0F&&candidate.measurement.other_gases_percent<=20.0F&&candidate.measurement.sample_event_interval_ms>=1000&&candidate.measurement.sample_event_interval_ms<=10000&&s.window_samples>=5&&s.window_samples<=60&&s.min_stable_duration_ms>=5000&&s.min_stable_duration_ms<=120000&&s.max_range_percent>=0.001F&&s.max_range_percent<=5.0F&&s.max_stddev_percent>=0.001F&&s.max_stddev_percent<=2.0F&&s.max_abs_slope_percent_per_s>=0.0001F&&s.max_abs_slope_percent_per_s<=1.0F&&cal.min_idle_hours>=10&&cal.min_idle_hours<=720&&cal.ambient_min_percent>=15.0F&&cal.ambient_min_percent<=20.95F&&cal.ambient_max_percent>=20.0F&&cal.ambient_max_percent<=23.0F&&cal.ambient_min_percent<cal.ambient_max_percent&&cal.auto_timeout_ms>=10000&&cal.auto_timeout_ms<=600000&&sensor.max_frame_age_ms>=1000&&sensor.max_frame_age_ms<=10000&&sensor.frame_timeout_ms>=1000&&sensor.frame_timeout_ms<=10000&&sensor.read_timeout_ms>=1000&&sensor.read_timeout_ms<=10000&&t.ntp_resync_hours>=1&&t.ntp_resync_hours<=24&&t.ntp_sync_timeout_ms>=3000&&t.ntp_sync_timeout_ms<=60000&&t.ntp_max_valid_age_hours>=1&&t.ntp_max_valid_age_hours<=168&&t.ntp_urgent_cooldown_ms>=10000&&t.ntp_urgent_cooldown_ms<=600000&&t.ntp_recent_sync_guard_ms>=60000&&t.ntp_recent_sync_guard_ms<=3600000&&t.command_clock_skew_tolerance_ms>=1000&&t.command_clock_skew_tolerance_ms<=30000&&candidate.mqtt_keepalive_seconds>=15&&candidate.mqtt_keepalive_seconds<=120;}
void configUpdate(const ParsedCommand&c,const CommandPayloadHash& hash,const char*payload){if(c.expectedRevision!=app.config.revision){simpleError(c,hash,errors::CONFIG_REVISION_CONFLICT,"expected_revision berbeda dari config aktif.",true);return;}AppConfig candidate=app.config;JsonDocument temp;JsonArray paths=temp["paths"].to<JsonArray>();bool pressureChanged=false;if(!applyConfig(payload,candidate,paths,pressureChanged)){simpleError(c,hash,errors::CONFIG_VALUE_OUT_OF_RANGE,"Perubahan config tidak dikenal atau di luar relasi aman.",false);return;}RuntimeSnapshot snapshot{};app.copySnapshot(snapshot);if(pressureChanged&&(!snapshot.sensor.valid||snapshot.pressureFaultLatched||snapshot.solenoidOpen||static_cast<uint32_t>(millis()-snapshot.sensor.capturedUptimeMs)>candidate.sensor.max_frame_age_ms||snapshot.sensor.pressureMbar>=candidate.pressure.pressure_warning_mbar)){simpleError(c,hash,errors::CONFIG_VALUE_OUT_OF_RANGE,"Pressure config hanya boleh diterapkan saat sample valid berada di bawah warning baru dan tidak ada fault.",false);return;}const uint32_t previous=candidate.revision;candidate.revision++;if(!app.configStore.save(candidate)){simpleError(c,hash,"NVS_WRITE_FAILED","Config gagal dipersist dan config lama tetap aktif.",true,ResponseStatus::Failed);return;}app.replaceConfig(candidate);ResponseBuilder b;JsonObject d;beginResponse(b,c.messageId,c.name,ResponseStatus::Completed,d);d["previous_revision"]=previous;d["config_revision"]=candidate.revision;d["applied_paths"]=paths;d["persisted_to_nvs"]=true;d["restart_required"]=false;finishResponse(b,c.messageId,c.name,ResponseStatus::Completed,hash,false);}
bool persistCalibrationChange(const CalibrationRecord& record,AppConfig& committedConfig){
    const CalibrationRecord previousRecord=app.calibration;
    if(!app.calibrationStore.save(record))return false;
    committedConfig=app.config;
    committedConfig.revision++;
    committedConfig.calibration.factor=record.factor;
    if(!app.configStore.save(committedConfig)){
        // The calibration record is written first so a failed config write can
        // be compensated by restoring the exact previous record. If even that
        // rollback fails, latch storage fault rather than activate mixed state.
        if(!app.calibrationStore.save(previousRecord))app.storageFaultLatched=true;
        return false;
    }
    app.calibration=record;
    app.replaceConfig(committedConfig);
    return true;
}
void manualCalibration(const ParsedCommand&c,const CommandPayloadHash& hash){const auto result=CalibrationEngine::validateManual(c.factor,app.config.calibration.factor);if(!result.valid){simpleError(c,hash,errors::CALIBRATION_FACTOR_OUT_OF_RANGE,"Factor calibration di luar 0.5–1.5.",false);return;}CalibrationRecord record=app.calibration;record.revision++;record.factor=result.newFactor;record.method=CalibrationMethod::Manual;networkTimeSync().formatNow(record.updatedAt,millis());AppConfig committed{};const float previous=app.config.calibration.factor;if(!persistCalibrationChange(record,committed)){simpleError(c,hash,"CALIBRATION_NVS_WRITE_FAILED","Factor lama tetap aktif karena transaksi NVS gagal.",true,ResponseStatus::Failed);return;}ResponseBuilder b;JsonObject d;beginResponse(b,c.messageId,c.name,ResponseStatus::Completed,d);d["calibration_id"]=c.messageId;d["method"]="manual";d["previous_factor"]=previous;d["new_factor"]=record.factor;d["persisted_to_nvs"]=true;d["config_revision"]=committed.revision;if(finishResponse(b,c.messageId,c.name,ResponseStatus::Completed,hash,false)){DisplayNotice notice{};notice.type=DisplayNoticeType::CalibrationDone;notice.startedUptimeMs=millis();notice.durationMs=5000;notice.previousFactor=previous;notice.newFactor=record.factor;app.setDisplayNotice(notice);}}

bool acceptedExternal(const ParsedCommand&c,const CommandPayloadHash& hash,OperationType type,const char*phase){
    RuntimeRecord record{};
    if(!app.runtimeStore.load(record)){app.storageFaultLatched=true;return false;}
    record.operation={};record.operation.type=type;
    std::strncpy(record.operation.messageId,c.messageId,36);std::strncpy(record.operation.name,c.name,39);
    record.operation.commandHash=hash;record.operation.startedUptimeMs=millis();
    record.phase=type==OperationType::Ota?PendingPhase::OtaPrecheck:PendingPhase::Active;
    std::strncpy(record.previousBootId,app.bootId,36);
    // RuntimeRecord already persists operationReason. For Wi-Fi verification
    // it stores the slot so a reboot terminal can still identify the staged
    // profile without changing the on-flash RuntimeRecord layout.
    if(type==OperationType::WifiUpdate)std::strncpy(record.operationReason,c.slot,sizeof(record.operationReason)-1);
    if(type==OperationType::Ota){
        std::strncpy(record.firmwareId,c.firmwareId,36);std::strncpy(record.targetVersion,c.version,23);
        std::strncpy(record.previousVersion,FIRMWARE_VERSION,23);std::strncpy(record.firmwareSha256,c.sha256,64);
        record.targetPartition[0]='\0';
    }
    if(!app.runtimeStore.saveOperation(record)){
        app.storageFaultLatched=true;
        simpleError(c,hash,"OUTBOX_STORAGE_ERROR","Operation record gagal disimpan; operasi tidak dimulai.",false);
        return false;
    }
    externalOperation=type;std::strncpy(externalOperationId,c.messageId,36);rememberHash(c,hash);
    ResponseBuilder builder;JsonObject data;beginResponse(builder,c.messageId,c.name,ResponseStatus::Accepted,data);
    if(type==OperationType::WifiUpdate){WifiConfigRecord wifiConfig{};app.copyWifiConfig(wifiConfig);data["slot"]=c.slot;data["phase"]=phase;data["previous_revision"]=wifiConfig.revision;}
    else{data["firmware_id"]=c.firmwareId;data["from_version"]=FIRMWARE_VERSION;data["target_version"]=c.version;data["ota_state"]=phase;}
    finishResponse(builder,c.messageId,c.name,ResponseStatus::Accepted,hash,false);
    return true;
}
void failExternalStart(const ParsedCommand&c,const CommandPayloadHash&hash,const char*code,const char*message){
    if(std::strcmp(c.name,"firmware.update")==0)app.clearOtaDisplay();
    ResponseBuilder builder;JsonObject data;beginResponse(builder,c.messageId,c.name,ResponseStatus::Failed,data);
    builder.setError(code,message,true);
    if(finishResponse(builder,c.messageId,c.name,ResponseStatus::Failed,hash,false,
                      OutboxPriority::P1Terminal,false,true)){
        if(!app.runtimeStore.clearOperation())app.storageFaultLatched=true;
        externalOperation=OperationType::None;externalOperationId[0]='\0';forgetHash(c.messageId);
    }
}
void startWifiUpdate(const ParsedCommand&c,const CommandPayloadHash& hash){WifiConfigRecord candidate{};if(!app.copyWifiConfig(candidate)){simpleError(c,hash,"INTERNAL_ERROR","Snapshot konfigurasi Wi-Fi tidak tersedia.",true);return;}if(c.expectedRevision!=candidate.revision){simpleError(c,hash,"WIFI_REVISION_CONFLICT","expected_revision berbeda.",true);return;}WifiProfile*profile=std::strcmp(c.slot,"primary")==0?&candidate.primary:&candidate.backup;profile->slot=std::strcmp(c.slot,"primary")==0?WifiSlot::Primary:WifiSlot::Backup;profile->enabled=c.enabled;profile->priority=profile->slot==WifiSlot::Primary?1:2;if(c.enabled){std::strncpy(profile->ssid,c.ssid,32);std::strncpy(profile->password,c.password,64);}if(!candidate.primary.enabled&&!candidate.backup.enabled){simpleError(c,hash,"WIFI_INVALID_CREDENTIALS","Primary dan backup tidak boleh keduanya disabled.",false);return;}candidate.revision++;WifiUpdateRequest request{};std::strncpy(request.commandId,c.messageId,36);std::strncpy(request.slot,c.slot,11);request.candidate=candidate;request.verifyTimeoutMs=c.verifyTimeoutMs;request.commandHash=hash;if(!acceptedExternal(c,hash,OperationType::WifiUpdate,"staged"))return;if(xQueueSend(app.wifiUpdateQueue,&request,0)!=pdTRUE)failExternalStart(c,hash,errors::DEVICE_BUSY,"Wi-Fi update queue sedang dipakai.");}
bool versionLower(const char*target,const char*current){unsigned ta=0,tb=0,tc=0,ca=0,cb=0,cc=0;if(std::sscanf(target,"%u.%u.%u",&ta,&tb,&tc)!=3||std::sscanf(current,"%u.%u.%u",&ca,&cb,&cc)!=3)return false;if(ta!=ca)return ta<ca;if(tb!=cb)return tb<cb;return tc<cc;}
void startOta(const ParsedCommand&c,const CommandPayloadHash& hash){
    if(std::strncmp(c.url,"https://",8)!=0){
        simpleError(c,hash,errors::OTA_URL_NOT_HTTPS,"OTA hanya menerima URL HTTPS.",false);return;
    }
    if(!c.allowDowngrade&&versionLower(c.version,FIRMWARE_VERSION)){
        simpleError(c,hash,errors::OTA_VERSION_DOWNGRADE_DENIED,
                    "Target firmware lebih rendah dan allow_downgrade=false.",false);return;
    }
    const esp_partition_t*target=esp_ota_get_next_update_partition(nullptr);
    if(!target||c.sizeBytes==0||c.sizeBytes>buildcfg::OTA_SLOT_SIZE_BYTES||c.sizeBytes>target->size){
        simpleError(c,hash,errors::OTA_PARTITION_TOO_SMALL,
                    "Ukuran BIN melebihi kapasitas slot OTA tidak aktif.",false);return;
    }
    if(ESP.getFreeHeap()<buildcfg::MIN_NORMAL_FREE_HEAP||
       heap_caps_get_largest_free_block(MALLOC_CAP_8BIT)<buildcfg::MIN_OTA_LARGEST_BLOCK){
        simpleError(c,hash,errors::OTA_INSUFFICIENT_MEMORY,
                    "Free heap atau largest free block tidak memenuhi batas OTA.",true);return;
    }
    OtaRequest request{};
    std::strncpy(request.commandId,c.messageId,36);std::strncpy(request.firmwareId,c.firmwareId,36);
    std::strncpy(request.version,c.version,23);std::strncpy(request.url,c.url,511);
    std::strncpy(request.sha256,c.sha256,64);request.sizeBytes=c.sizeBytes;
    request.rebootDelayMs=c.rebootDelayMs;request.allowDowngrade=c.allowDowngrade;request.commandHash=hash;
    if(!acceptedExternal(c,hash,OperationType::Ota,"ota_precheck"))return;
    OtaDisplayStatus display{};display.phase=OtaDisplayPhase::Precheck;display.phaseStartedUptimeMs=millis();
    display.totalBytes=c.sizeBytes;display.rebootDelayMs=c.rebootDelayMs;
    std::strncpy(display.previousVersion,FIRMWARE_VERSION,sizeof(display.previousVersion)-1);
    std::strncpy(display.targetVersion,c.version,sizeof(display.targetVersion)-1);
    app.setOtaDisplay(display);
    if(!startOtaTask()||xQueueSend(app.otaRequestQueue,&request,0)!=pdTRUE)
        failExternalStart(c,hash,errors::OTA_DEVICE_BUSY,"OTA worker sedang digunakan.");
}

void dispatch(const CommandParseOutcome&o,const char*payload){const ParsedCommand&c=o.command;rememberHash(c,o.payloadHash);if(isMutating(c.type)&&busy()){simpleError(c,o.payloadHash,errors::DEVICE_BUSY,"Satu operasi mutating/asynchronous sedang aktif.",true);return;}if(isMutating(c.type)&&c.type!=CommandType::FaultReset){RuntimeSnapshot snapshot{};if(!app.copySnapshot(snapshot)||snapshot.state!=MachineState::Idle||snapshot.solenoidOpen){simpleError(c,o.payloadHash,errors::DEVICE_BUSY,"Command mutating hanya boleh dimulai saat FSM idle dan valve closed.",true);return;}}if(isMutating(c.type)&&!app.outboxStore.admissionAvailable()){simpleError(c,o.payloadHash,errors::OUTBOX_FULL,"Reserve terminal/safety tidak tersedia.",true);return;}auto control=[&](ControlAction action,float age=0.0F){if(!sendControl(c,action,age))simpleError(c,o.payloadHash,errors::DEVICE_BUSY,"Control command queue penuh; command tidak dijalankan.",true);};switch(c.type){case CommandType::DevicePing:completePing(c,o.payloadHash);break;case CommandType::DeviceSnapshotRead:completeSnapshot(c,o.payloadHash);break;case CommandType::SensorRead:completeSensorRead(c,o.payloadHash);break;case CommandType::ConfigRead:completeConfigRead(c,o.payloadHash);break;case CommandType::WifiConfigRead:completeWifiRead(c,o.payloadHash);break;case CommandType::ConfigUpdate:configUpdate(c,o.payloadHash,payload);break;case CommandType::CalibrationManualApply:manualCalibration(c,o.payloadHash);break;case CommandType::MeasurementStart:control(ControlAction::StartMeasurement);break;case CommandType::MeasurementCancel:control(ControlAction::CancelMeasurement);break;case CommandType::SensorStreamStart:control(ControlAction::StartStream);break;case CommandType::SensorStreamStop:control(ControlAction::StopStream);break;case CommandType::CalibrationAutoStart:{float age=0.0F;if(!calibrationIdleEligible(age)){simpleError(c,o.payloadHash,errors::CALIBRATION_IDLE_TIME_NOT_MET,"Idle ambient minimum belum terbukti oleh monotonic uptime atau UTC valid.",true);break;}control(ControlAction::StartAutoCalibration,age);break;}case CommandType::FaultReset:control(ControlAction::ResetFault);break;case CommandType::DeviceRestart:control(ControlAction::PrepareRestart);break;case CommandType::WifiConfigUpdate:startWifiUpdate(c,o.payloadHash);break;case CommandType::FirmwareUpdate:startOta(c,o.payloadHash);break;default:simpleError(c,o.payloadHash,errors::UNKNOWN_COMMAND,"Command tidak dikenal.",false);break;}}

void replay(const char*payload,size_t length){enqueueOutbound(TopicKind::Response,payload,length,1,false,false);}
void handleInbound(const InboundMqttMessage&msg){
    // The guard releases the fixed pool slot on every return path.
    struct Release { uint8_t index; ~Release(){app.releaseInbound(index);} } release{msg.poolIndex};
    char*payload=app.inboundBuffer(msg.poolIndex);
    const auto outcome=CommandParser::parse(payload,msg.length);
    if(outcome.result==CommandParseResult::InvalidJson||outcome.result==CommandParseResult::InvalidCorrelation){
        commandBuzzer(commandFeedbackForParseResult(outcome.result));return;
    }
    const auto&command=outcome.command;
    auto conflict=[&](){
        commandBuzzer(CommandFeedback::Invalid);
        simpleError(command,outcome.payloadHash,errors::MESSAGE_ID_CONFLICT,
                    "message_id sudah digunakan dengan payload/name berbeda.",false,
                    ResponseStatus::Rejected,true);
    };
    if(auto*known=findEntry(command.messageId)){
        if(std::strcmp(known->name,command.name)!=0||!commandPayloadHashEqual(known->hash,outcome.payloadHash)){
            conflict();return;
        }
        if(!known->terminal){
            if(std::strcmp(acceptedReplay.id,command.messageId)==0&&acceptedReplay.length)
                replay(acceptedReplay.payload,acceptedReplay.length);
            // Pending queue/sensor/terminal commit: do not dispatch a second time.
            return;
        }
    }
    size_t priorLength=0;
    const auto duplicate=app.dedupStore.lookup(command.messageId,command.name,outcome.payloadHash,
                                             applicationScratch,sizeof(applicationScratch),priorLength);
    if(duplicate==DedupResult::ReplayAvailable){replay(applicationScratch,priorLength);return;}
    if(duplicate==DedupResult::Conflict){conflict();return;}
    if(duplicate==DedupResult::PayloadMissing){
        app.storageFaultLatched=true;
        Serial.println("DEDUP_REPLAY_PAYLOAD_MISSING: original command suppressed");
        return;
    }
    if(findEntry(command.messageId)){
        // RAM-only rejection/read response, or an evicted exact terminal.
        // Never turn a duplicate into a new operation or a new terminal.
        Serial.println("DEDUP_REPLAY_PAYLOAD_MISSING: RAM fingerprint retained");
        return;
    }
    rememberHash(command,outcome.payloadHash);
    if(outcome.result==CommandParseResult::UnknownCommand){
        commandBuzzer(commandFeedbackForParseResult(outcome.result));
        simpleError(command,outcome.payloadHash,errors::UNKNOWN_COMMAND,"Command tidak dikenal.",false);return;
    }
    if(outcome.result==CommandParseResult::SchemaError){
        commandBuzzer(commandFeedbackForParseResult(outcome.result));
        simpleError(command,outcome.payloadHash,errors::SCHEMA_VALIDATION_FAILED,
                    "Envelope/data command tidak sesuai schema.",false,
                    ResponseStatus::Rejected,false,outcome.errorField);return;
    }
    const uint32_t now=millis();
    if(!networkTimeSync().valid(now))urgentNtp();
    const auto timeResult=networkTimeSync().validateCommand(command,now);
    if(timeResult!=CommandTimeResult::Allowed){
        commandBuzzer(commandFeedbackForTimeResult(timeResult));
        if(timeResult!=CommandTimeResult::InvalidWindow)urgentNtp();
        const char*code=timeResult==CommandTimeResult::TimeNotValid?errors::TIME_NOT_VALID:
            (timeResult==CommandTimeResult::IssuedInFuture?errors::COMMAND_ISSUED_IN_FUTURE:
            (timeResult==CommandTimeResult::Expired?errors::COMMAND_EXPIRED:errors::SCHEMA_VALIDATION_FAILED));
        const char*message=timeResult==CommandTimeResult::TimeNotValid?
            "Wall clock belum dapat memverifikasi masa berlaku command.":
            (timeResult==CommandTimeResult::IssuedInFuture?
            "issued_at melewati toleransi clock device.":
            (timeResult==CommandTimeResult::Expired?
            "Command diterima pada atau setelah expires_at dan tidak dieksekusi.":
            "issued_at/expires_at tidak membentuk acceptance window yang valid."));
        simpleError(command,outcome.payloadHash,code,message,
                    timeResult!=CommandTimeResult::InvalidWindow,ResponseStatus::Rejected,false,
                    timeResult==CommandTimeResult::InvalidWindow?"issued_at/expires_at":nullptr);return;
    }
    commandBuzzer(commandFeedbackForTimeResult(timeResult));dispatch(outcome,payload);
}

void eventFsm(const ControlResult&r){const int index=app.acquireOutbound();if(index<0)return;char id[37];MessageId::generate(id);char at[30];const bool valid=networkTimeSync().formatNow(at,millis());RuntimeSnapshot s{};app.copySnapshot(s);const uint32_t connectionSeq=s.connectionSequence?s.connectionSequence:1U;EventBuilder b;JsonObject d=b.begin(id,"fsm.changed",at,valid,millis(),app.bootId,app.nextEventSequence(),connectionSeq);d["from"]=MachineFsm::name(r.fromState);d["to"]=MachineFsm::name(r.toState);d["reason"]=r.reason;r.messageId[0]?d["command_id"].set(r.messageId):d["command_id"].set(nullptr);char*buffer=app.outboundBuffer(index);const size_t len=b.serialize(buffer,buildcfg::MQTT_MAX_PAYLOAD+1);OutboundMqttMessage msg{static_cast<uint8_t>(index),static_cast<uint16_t>(len),TopicKind::Event,1,false,false};if(len==0||xQueueSend(app.outboundQueue,&msg,0)!=pdTRUE)app.releaseOutbound(index);}
void eventSample(const ControlResult&r){const char*name=std::strcmp(r.name,"measurement.start")==0?"measurement.sample":"sensor.stream.sample";const int index=app.acquireOutbound();if(index<0)return;char id[37];MessageId::generate(id);char at[30];const bool valid=networkTimeSync().formatNow(at,millis());RuntimeSnapshot s{};app.copySnapshot(s);const uint32_t connectionSeq=s.connectionSequence?s.connectionSequence:1U;EventBuilder b;JsonObject d=b.begin(id,name,at,valid,millis(),app.bootId,app.nextEventSequence(),connectionSeq);if(name[0]=='m')d["measurement_id"]=r.messageId;else d["stream_id"]=r.messageId;d["sample_index"]=r.sampleCount;d["oxygen_raw_percent"]=r.sample.oxygenRawPercent;d["oxygen_calibrated_percent"]=r.sample.oxygenCalibratedPercent;d["pp_o2_mbar"]=r.sample.ppO2Mbar;d["pressure_mbar"]=r.sample.pressureMbar;d["temperature_celsius"]=r.sample.temperatureCelsius;if(name[0]=='m')d["stable_now"]=r.stability.stable;else d["sensor_status"]="0000";char*buffer=app.outboundBuffer(index);const size_t len=b.serialize(buffer,buildcfg::MQTT_MAX_PAYLOAD+1);OutboundMqttMessage msg{static_cast<uint8_t>(index),static_cast<uint16_t>(len),TopicKind::Event,0,false,false};if(len==0||xQueueSend(app.outboundQueue,&msg,0)!=pdTRUE)app.releaseOutbound(index);}
void eventSensor(const ControlResult&r){const int index=app.acquireOutbound();if(index<0)return;const char*name=r.type==ControlResultType::SensorConnectionLost?"sensor.connection_lost":(r.type==ControlResultType::SensorConnectionRestored?"sensor.connection_restored":"sensor.error");char id[37];MessageId::generate(id);char at[30];const bool valid=networkTimeSync().formatNow(at,millis());RuntimeSnapshot s{};app.copySnapshot(s);const uint32_t connectionSeq=s.connectionSequence?s.connectionSequence:1U;EventBuilder b;JsonObject d=b.begin(id,name,at,valid,millis(),app.bootId,app.nextEventSequence(),connectionSeq);if(r.type==ControlResultType::SensorConnectionLost){d["last_frame_age_ms"]=r.durationMs;d["frame_timeout_ms"]=app.config.sensor.frame_timeout_ms;}else if(r.type==ControlResultType::SensorConnectionRestored){d["downtime_ms"]=r.durationMs;d["sensor_status"]="0000";}else{d["code"]=r.code;d["raw_frame"]=r.rawFrame;d["consecutive_count"]=r.sampleCount;}char*buffer=app.outboundBuffer(index);const size_t len=b.serialize(buffer,buildcfg::MQTT_MAX_PAYLOAD+1);OutboundMqttMessage msg{static_cast<uint8_t>(index),static_cast<uint16_t>(len),TopicKind::Event,1,false,false};if(len==0||xQueueSend(app.outboundQueue,&msg,0)!=pdTRUE)app.releaseOutbound(index);}
AlarmCorrelation* alarmFor(const char*code,bool create){for(auto&a:alarms)if(a.active&&std::strcmp(a.code,code)==0)return &a;if(!create)return nullptr;for(auto&a:alarms)if(!a.active){a.active=true;std::strncpy(a.code,code,39);MessageId::generate(a.alarmId);return &a;}return nullptr;}
void eventAlarm(const ControlResult&r,bool raised){AlarmCorrelation*a=alarmFor(r.code,raised);if(!a)return;char id[37];MessageId::generate(id);char at[30];const bool valid=networkTimeSync().formatNow(at,millis());RuntimeSnapshot s{};app.copySnapshot(s);const uint32_t connectionSeq=s.connectionSequence?s.connectionSequence:1U;EventBuilder b;JsonObject d=b.begin(id,raised?"alarm.raised":"alarm.cleared",at,valid,millis(),app.bootId,app.nextEventSequence(),connectionSeq);d["alarm_id"]=a->alarmId;d["code"]=r.code;const bool critical=std::strcmp(r.code,errors::PRESSURE_OVER_LIMIT)==0||std::strcmp(r.code,errors::PRESSURE_SENSOR_INVALID_DURING_FLOW)==0;const bool pressureAlarm=critical||std::strcmp(r.code,errors::PRESSURE_WARNING)==0;if(raised){d["severity"]=critical?"critical":(std::strcmp(r.code,errors::PRESSURE_WARNING)==0?"warning":"error");d["message"]=r.reason;d["latched"]=std::strcmp(r.code,errors::PRESSURE_WARNING)!=0;}else d["clear_reason"]=r.reason;JsonObject details=d["details"].to<JsonObject>();if(pressureAlarm){details["pressure_mbar"]=r.sample.pressureMbar;details["warning_mbar"]=app.config.pressure.pressure_warning_mbar;details["trip_mbar"]=app.config.pressure.pressure_trip_mbar;details["clear_mbar"]=app.config.pressure.pressure_clear_mbar;details["solenoid_open"]=r.solenoidOpen;}else{details["last_frame_age_ms"]=r.durationMs;details["frame_timeout_ms"]=app.config.sensor.frame_timeout_ms;details["consecutive_count"]=r.sampleCount;}char*payload=applicationScratch;const size_t len=b.serialize(payload,sizeof(applicationScratch));const OutboxPriority priority=raised&&critical?OutboxPriority::P0Safety:OutboxPriority::P1Terminal;if(enqueueOutbound(TopicKind::Event,payload,len,1,false,true,priority,id)&&!raised)*a={};}

void handleControlResult(ControlResult& r){if(r.recoveryTerminal)app.setRecoveryTerminal(r.messageId);if(r.type==ControlResultType::StateChanged){eventFsm(r);return;}if(r.type==ControlResultType::ProgressSample){eventSample(r);return;}if(r.type==ControlResultType::SensorConnectionLost||r.type==ControlResultType::SensorConnectionRestored||r.type==ControlResultType::SensorError){eventSensor(r);return;}if(r.type==ControlResultType::AlarmRaised||r.type==ControlResultType::AlarmCleared){eventAlarm(r,r.type==ControlResultType::AlarmRaised);return;}ResponseStatus status=r.type==ControlResultType::Accepted?ResponseStatus::Accepted:(r.type==ControlResultType::Completed?ResponseStatus::Completed:(r.type==ControlResultType::Rejected?ResponseStatus::Rejected:ResponseStatus::Failed));if(r.type==ControlResultType::Completed&&r.flowStarted&&std::strcmp(r.name,"measurement.start")==0){char occurredAt[30]{};const bool timeValid=networkTimeSync().formatNow(occurredAt,millis());if(!app.runtimeStore.recordMeasurement(r.messageId,app.bootId,millis(),occurredAt,timeValid,r.nitrogenPercent,"stable"))app.storageFaultLatched=true;}const float previousCalibrationFactor=app.config.calibration.factor;if(r.type==ControlResultType::Completed&&std::strcmp(r.name,"calibration.auto.start")==0){CalibrationRecord record=app.calibration;record.revision++;record.factor=r.calibrationFactor;record.rawReference=r.stability.mean;record.method=CalibrationMethod::Auto;networkTimeSync().formatNow(record.updatedAt,millis());AppConfig committed{};if(!persistCalibrationChange(record,committed)){r.type=ControlResultType::Failed;status=ResponseStatus::Failed;std::strncpy(r.code,"CALIBRATION_NVS_WRITE_FAILED",39);std::strncpy(r.reason,"Factor lama tetap aktif karena transaksi NVS gagal.",119);}}
    ResponseBuilder b;JsonObject d;beginResponse(b,r.messageId,r.name,status,d);if(std::strcmp(r.name,"measurement.start")==0){d["measurement_id"]=r.messageId;d["solenoid_open"]=r.solenoidOpen;d["sample_count"]=r.sampleCount;if(status==ResponseStatus::Accepted){d["fsm"]="measurement_precheck";d["timeout_ms"]=r.durationMs;d["started_uptime_ms"]=r.startedUptimeMs;}else if(status==ResponseStatus::Completed){char startedAt[30]{};char completedAt[30]{};const uint32_t now=millis();if(networkTimeSync().formatAtUptime(startedAt,now,r.startedUptimeMs))d["started_at"]=startedAt;else d["started_at"]=nullptr;if(networkTimeSync().formatNow(completedAt,now))d["completed_at"]=completedAt;else d["completed_at"]=nullptr;d["duration_ms"]=r.durationMs;d["oxygen_raw_percent"]=r.sample.oxygenRawPercent;d["calibration_factor"]=r.calibrationFactor;d["oxygen_calibrated_percent"]=r.sample.oxygenCalibratedPercent;d["other_gases_percent"]=app.config.measurement.other_gases_percent;d["nitrogen_percent_calculated"]=r.nitrogenPercent;d["pp_o2_mbar"]=r.sample.ppO2Mbar;d["pressure_mbar"]=r.sample.pressureMbar;d["temperature_celsius"]=r.sample.temperatureCelsius;d["window_range_percent"]=r.stability.range;d["window_stddev_percent"]=r.stability.stddev;d["window_slope_percent_per_s"]=r.stability.slopePerSecond;d["quality"]="stable";}else if(status==ResponseStatus::Failed&&r.relatedMessageId[0]){d["cancelled_by_message_id"]=r.relatedMessageId;d["reason"]=r.reason;}}
    else if(std::strcmp(r.name,"measurement.cancel")==0){d["measurement_id"]=r.relatedMessageId;d["cancelled"]=true;d["solenoid_open"]=false;d["fsm"]="idle";}
    else if(std::strcmp(r.name,"sensor.stream.start")==0||std::strcmp(r.name,"sensor.stream.stop")==0){d["stream_id"]=std::strcmp(r.name,"sensor.stream.stop")==0?r.relatedMessageId:r.messageId;if(status==ResponseStatus::Accepted){d["interval_ms"]=r.intervalMs;d["duration_ms"]=r.durationMs;d["started_uptime_ms"]=r.startedUptimeMs;}else{d["sent_samples"]=r.sampleCount;d["stop_reason"]=r.reason;if(std::strcmp(r.name,"sensor.stream.start")==0&&r.relatedMessageId[0])d["stopped_by_message_id"]=r.relatedMessageId;}}
    else if(std::strcmp(r.name,"calibration.auto.start")==0){d["calibration_id"]=r.messageId;if(status==ResponseStatus::Accepted){d["fsm"]="calibration_sampling";d["last_measurement_age_hours"]=r.lastMeasurementAgeHours;}else if(status==ResponseStatus::Completed){d["method"]="auto";d["target_oxygen_percent"]=20.95;d["stable_raw_oxygen_percent"]=r.stability.mean;d["previous_factor"]=previousCalibrationFactor;d["new_factor"]=r.calibrationFactor;d["formula"]="20.95 / stable_raw";d["persisted_to_nvs"]=true;d["config_revision"]=app.config.revision;}}
    else if(std::strcmp(r.name,"fault.reset")==0){JsonArray cleared=d["cleared"].to<JsonArray>();if(r.clearedPressure)cleared.add(r.pressureFaultCode[0]?r.pressureFaultCode:errors::PRESSURE_OVER_LIMIT);if(r.clearedSensor)cleared.add(errors::SENSOR_FRAME_TIMEOUT);JsonArray remaining=d["remaining"].to<JsonArray>();if(r.remainingPressure)remaining.add(r.pressureFaultCode[0]?r.pressureFaultCode:errors::PRESSURE_OVER_LIMIT);if(r.remainingSensor)remaining.add(errors::SENSOR_FRAME_TIMEOUT);d["fsm"]=(r.remainingPressure||r.remainingSensor)?"error":"idle";d["solenoid_open"]=false;if(r.clearedPressure){d["pressure_mbar"]=r.sample.pressureMbar;d["clear_mbar"]=app.config.pressure.pressure_clear_mbar;d["clear_duration_ms"]=app.config.pressure.pressure_clear_duration_ms;}}
    else if(std::strcmp(r.name,"wifi.config.update")==0){RuntimeSnapshot snapshot{};app.copySnapshot(snapshot);WifiConfigRecord wifiConfig{};app.copyWifiConfig(wifiConfig);d["slot"]=r.slot;d["verified"]=status==ResponseStatus::Completed;d["committed"]=status==ResponseStatus::Completed;d["wifi_revision"]=wifiConfig.revision;d["active_slot"]=snapshot.activeWifiSlot;}
    else if(std::strcmp(r.name,"firmware.update")==0){d["firmware_id"]=r.firmwareId;d["from_version"]=r.previousVersion;d["target_version"]=r.targetVersion;if(status==ResponseStatus::Completed){d["version"]=FIRMWARE_VERSION;d["sha256_verified"]=true;d["boot_validated"]=true;}d["rollback"]=std::strcmp(r.code,errors::OTA_ROLLED_BACK)==0;}
    else if(std::strcmp(r.name,"device.restart")==0){if(status==ResponseStatus::Accepted){d["restart_in_ms"]=r.durationMs;d["solenoid_open"]=false;}else if(status==ResponseStatus::Completed){d["restart_reason"]=r.reason;d["firmware_version"]=FIRMWARE_VERSION;}else d["solenoid_open"]=false;}
    if(status==ResponseStatus::Rejected||status==ResponseStatus::Failed){
        b.setError(r.code[0]?r.code:"INTERNAL_ERROR",r.reason[0]?r.reason:"Operasi gagal.",controlErrorRetryable(r.code));
        if(r.recoveryTerminal){
            JsonObject details=b.errorDetails();
            recoveryContext.previousBootId[0]?details["previous_boot_id"].set(recoveryContext.previousBootId):details["previous_boot_id"].set(nullptr);
            details["reset_reason"]=recoveryContext.resetReason[0]?recoveryContext.resetReason:"unknown";
            details["interrupted_phase"]=recoveryContext.interruptedPhase[0]?recoveryContext.interruptedPhase:"unknown";
            JsonObject safe=details["safe_output_state"].to<JsonObject>();
            safe["solenoid_open"]=r.solenoidOpen;
        }
    }
    const bool terminal=status!=ResponseStatus::Accepted;
    const bool safetyFailure=status==ResponseStatus::Failed&&
        (std::strcmp(r.code,errors::PRESSURE_OVER_LIMIT)==0||
         std::strcmp(r.code,errors::PRESSURE_SENSOR_INVALID_DURING_FLOW)==0);
    const OutboxPriority priority=safetyFailure?OutboxPriority::P0Safety:OutboxPriority::P1Terminal;
    const CommandPayloadHash commandHash=commandPayloadHashEmpty(r.commandHash)?findHash(r.messageId):r.commandHash;
    const bool cleanupExternal=std::strcmp(externalOperationId,r.messageId)==0;
    const bool persisted=finishResponse(b,r.messageId,r.name,status,commandHash,terminal&&!r.recoveryTerminal,priority,r.recoveryTerminal,cleanupExternal);
    if(terminal&&persisted){
        showTerminalNotice(r,status,previousCalibrationFactor);
        if(r.recoveryTerminal&&!app.runtimeStore.clearOperation())app.storageFaultLatched=true;
        if(cleanupExternal){
            if(!app.runtimeStore.clearOperation())app.storageFaultLatched=true;
            externalOperation=OperationType::None;
            externalOperationId[0]='\0';
        }
        forgetHash(r.messageId);
    }
}

void recoverInterrupted(){RuntimeRecord runtime{};if(!app.runtimeStore.load(runtime)){app.storageFaultLatched=true;return;}if(runtime.phase==PendingPhase::BootPending){std::strncpy(bootPreviousFirmwareVersion,runtime.previousVersion,23);std::strncpy(bootPendingOtaCommandId,runtime.operation.messageId,36);}if(runtime.phase==PendingPhase::None){RuntimeSnapshot snapshot{};app.copySnapshot(snapshot);app.setRecoveryPending(false);return;}if(!MessageId::validUuidV4(runtime.operation.messageId)||SchemaValidator::commandType(runtime.operation.name)==CommandType::Unknown){app.storageFaultLatched=true;return;}size_t priorLength=0;const auto known=app.dedupStore.lookup(runtime.operation.messageId,runtime.operation.name,runtime.operation.commandHash,replayScratch,sizeof(replayScratch),priorLength);if(known==DedupResult::ReplayAvailable){app.setRecoveryTerminal(runtime.operation.messageId);if(enqueueOutbound(TopicKind::Response,replayScratch,priorLength,1,false,true,OutboxPriority::P1Terminal,runtime.operation.messageId)){if(!app.runtimeStore.clearOperation())app.storageFaultLatched=true;}else app.storageFaultLatched=true;return;}if(known!=DedupResult::NotFound){app.storageFaultLatched=true;return;}app.wifiStore.rollbackStaged();ControlResult r{};r.recoveryTerminal=true;std::strncpy(r.messageId,runtime.operation.messageId,36);std::strncpy(r.name,runtime.operation.name,39);std::strncpy(r.firmwareId,runtime.firmwareId,36);std::strncpy(r.previousVersion,runtime.previousVersion,23);std::strncpy(r.targetVersion,runtime.targetVersion,23);recoveryContext=RecoveryResponseContext{};std::strncpy(recoveryContext.previousBootId,runtime.previousBootId,sizeof(recoveryContext.previousBootId)-1);std::strncpy(recoveryContext.interruptedPhase,recoveryInterruptedPhase(runtime.operation.type,runtime.phase),sizeof(recoveryContext.interruptedPhase)-1);std::strncpy(recoveryContext.resetReason,resetReasonName(),sizeof(recoveryContext.resetReason)-1);if(runtime.operation.type==OperationType::WifiUpdate)std::strncpy(r.slot,runtime.operationReason,sizeof(r.slot)-1);r.solenoidOpen=app.solenoid.isOpen();r.commandHash=runtime.operation.commandHash;if(runtime.phase==PendingPhase::RestartArmed&&std::strcmp(runtime.operation.name,"device.restart")==0&&esp_reset_reason()==ESP_RST_SW){r.type=ControlResultType::Completed;std::strncpy(r.reason,runtime.operationReason[0]?runtime.operationReason:"software_restart",119);}else if(runtime.phase==PendingPhase::BootPending){const esp_partition_t*running=esp_ota_get_running_partition();const bool identityMatches=running&&std::strcmp(runtime.targetVersion,FIRMWARE_VERSION)==0&&runtime.targetPartition[0]&&std::strcmp(runtime.targetPartition,running->label)==0;if(!identityMatches){r.type=ControlResultType::Failed;std::strncpy(r.code,errors::OTA_ROLLED_BACK,39);std::strncpy(r.reason,"Bootloader kembali ke firmware sebelumnya atau target partition tidak cocok.",119);}else{esp_ota_img_states_t state=ESP_OTA_IMG_UNDEFINED;const esp_err_t stateResult=esp_ota_get_state_partition(running,&state);const bool needsMark=stateResult==ESP_OK&&state==ESP_OTA_IMG_PENDING_VERIFY;const bool validAlready=stateResult==ESP_OK&&(state==ESP_OTA_IMG_VALID||state==ESP_OTA_IMG_UNDEFINED);if((needsMark&&esp_ota_mark_app_valid_cancel_rollback()==ESP_OK)||validAlready){r.type=ControlResultType::Completed;std::strncpy(r.reason,"ota_boot_validated",119);}else{r.type=ControlResultType::Failed;std::strncpy(r.code,errors::OTA_BOOT_VALIDATION_FAILED,39);std::strncpy(r.reason,"Firmware baru hidup tetapi validasi boot gagal.",119);}}}else{r.type=ControlResultType::Failed;std::strncpy(r.code,errors::DEVICE_REBOOTED_DURING_OPERATION,39);std::strncpy(r.reason,"Operasi non-resumable diterminasi setelah reboot.",119);}
    // ApplicationTask itself performs boot recovery. Sending this result into
    // its own bounded queue could drop the only terminal record when the queue
    // is already full. Process it synchronously so the terminal retry logic
    // remains authoritative and no interrupted operation is lost.
    handleControlResult(r);
    recoveryContext=RecoveryResponseContext{};
}

void task(void*){while(!app.systemReady())vTaskDelay(pdMS_TO_TICKS(10));recoverInterrupted();for(;;){pollLwtBuildRequests();pollEventRequests();InboundMqttMessage inbound{};if(xQueueReceive(app.inboundQueue,&inbound,pdMS_TO_TICKS(10))==pdTRUE)handleInbound(inbound);ControlResult result{};while(xQueueReceive(app.controlResultQueue,&result,0)==pdTRUE)handleControlResult(result);pollSensorReads();pollPendingTerminals();pollLwtBuildRequests();pollEventRequests();minimumFreeStackBytes.store(static_cast<uint32_t>(uxTaskGetStackHighWaterMark(nullptr)),std::memory_order_relaxed);}}
}

uint32_t applicationStackHighWaterMarkBytes(){return minimumFreeStackBytes.load(std::memory_order_relaxed);}
uint32_t commandFeedbackQueueDropCount(){return commandFeedbackQueueDrops.load(std::memory_order_relaxed);}

bool startApplicationTask(){TaskHandle_t handle=nullptr;return xTaskCreatePinnedToCore(task,"ApplicationTask",taskcfg::APPLICATION_STACK,nullptr,taskcfg::APPLICATION_PRIORITY,&handle,taskcfg::APPLICATION_CORE)==pdPASS;}
