#include "tasks/ota_task.h"
#include "app/app_context.h"
#include "task_config.h"
#include "network/ota_manager.h"
#include "app_version.h"
#include "error_codes.h"
#include <Arduino.h>
#include <esp_ota_ops.h>
#include <cstring>

namespace {
OtaRequest current{};
TaskHandle_t otaHandle=nullptr;
uint8_t lastPercent=0;
uint8_t lastDisplayPercent=255;
uint32_t lastProgressMs=0;

void updateOtaDisplay(OtaDisplayPhase phase,uint32_t downloaded=0,uint32_t total=0,uint8_t percent=0){
    RuntimeSnapshot snapshot{};app.copySnapshot(snapshot);
    OtaDisplayStatus display=snapshot.otaDisplay;
    if(display.phase!=phase)display.phaseStartedUptimeMs=millis();
    display.phase=phase;display.downloadedBytes=downloaded;display.totalBytes=total;
    display.percent=percent;display.rebootDelayMs=current.rebootDelayMs;
    std::strncpy(display.previousVersion,FIRMWARE_VERSION,sizeof(display.previousVersion)-1);
    std::strncpy(display.targetVersion,current.version,sizeof(display.targetVersion)-1);
    app.setOtaDisplay(display);
}

void queueEvent(EventRequestType type,uint32_t downloaded=0,uint32_t total=0,uint8_t percent=0){
    EventRequest request{};request.type=type;request.occurredUptimeMs=millis();
    RuntimeSnapshot snapshot{};app.copySnapshot(snapshot);
    request.connectionSequence=snapshot.connectionSequence;
    std::strncpy(request.commandId,current.commandId,36);
    std::strncpy(request.entityId,current.firmwareId,36);
    if(type==EventRequestType::OtaProgress){
        request.valueA=downloaded;request.valueB=total;request.percent=percent;
    }else request.valueA=current.rebootDelayMs;
    xQueueSend(app.eventRequestQueue,&request,0); // Progress/downloaded are explicitly best-effort.
}

void progress(uint32_t downloaded,uint32_t total){
    if(total==0)return;
    const uint8_t percent=static_cast<uint8_t>((static_cast<uint64_t>(downloaded)*100U)/total);
    if(percent!=lastDisplayPercent){lastDisplayPercent=percent;updateOtaDisplay(OtaDisplayPhase::Downloading,downloaded,total,percent);}
    if(percent>=lastPercent+5||static_cast<uint32_t>(millis()-lastProgressMs)>=5000||percent==100){
        lastPercent=percent;lastProgressMs=millis();
        queueEvent(EventRequestType::OtaProgress,downloaded,total,percent);
    }
}

bool persistPhase(PendingPhase phase,const char*targetPartition=nullptr){
    RuntimeRecord runtime{};
    if(!app.runtimeStore.load(runtime)||
       std::strcmp(runtime.operation.messageId,current.commandId)!=0||
       std::strcmp(runtime.operation.name,"firmware.update")!=0){
        app.storageFaultLatched=true;return false;
    }
    runtime.phase=phase;
    if(targetPartition){
        std::memset(runtime.targetPartition,0,sizeof(runtime.targetPartition));
        std::strncpy(runtime.targetPartition,targetPartition,sizeof(runtime.targetPartition)-1);
    }
    if(!app.runtimeStore.saveOperation(runtime)){app.storageFaultLatched=true;return false;}
    return true;
}

bool beginVerifying(){const bool persisted=persistPhase(PendingPhase::OtaVerifying);if(persisted)updateOtaDisplay(OtaDisplayPhase::Verifying,current.sizeBytes,current.sizeBytes,100);return persisted;}

const char* errorCode(OtaResultCode value){
    switch(value){
        case OtaResultCode::InvalidUrl:return errors::OTA_URL_NOT_HTTPS;
        case OtaResultCode::InsufficientMemory:return errors::OTA_INSUFFICIENT_MEMORY;
        case OtaResultCode::TlsVerifyFailed:return errors::OTA_TLS_VERIFY_FAILED;
        case OtaResultCode::HttpError:
        case OtaResultCode::DownloadTimeout:return errors::OTA_HTTP_STATUS;
        case OtaResultCode::SizeMismatch:return errors::OTA_SIZE_MISMATCH;
        case OtaResultCode::PartitionTooSmall:return errors::OTA_PARTITION_TOO_SMALL;
        case OtaResultCode::WriteFailed:return errors::OTA_WRITE_FAILED;
        case OtaResultCode::HashMismatch:return errors::OTA_SHA256_MISMATCH;
        case OtaResultCode::ImageInvalid:return errors::OTA_IMAGE_INVALID;
        case OtaResultCode::StatePersistFailed:return "NVS_WRITE_FAILED";
        default:return "INTERNAL_ERROR";
    }
}

void failed(OtaResultCode value,const char*reason=nullptr){
    app.clearOtaDisplay();
    DisplayNotice notice{};notice.type=DisplayNoticeType::OperationFailed;
    notice.startedUptimeMs=millis();notice.durationMs=5000;
    std::strncpy(notice.code,errorCode(value),sizeof(notice.code)-1);app.setDisplayNotice(notice);
    ControlResult result{};result.type=ControlResultType::Failed;
    std::strncpy(result.messageId,current.commandId,36);
    std::strncpy(result.name,"firmware.update",39);
    std::strncpy(result.code,errorCode(value),39);
    std::strncpy(result.reason,reason?reason:"OTA gagal; image aktif tidak diubah.",119);
    std::strncpy(result.firmwareId,current.firmwareId,36);
    std::strncpy(result.previousVersion,FIRMWARE_VERSION,23);
    std::strncpy(result.targetVersion,current.version,23);
    result.commandHash=current.commandHash;
    xQueueSend(app.controlResultQueue,&result,portMAX_DELAY);
    BuzzerRequest buzzer{BuzzerPattern::OtaFailed,90};xQueueSend(app.buzzerQueue,&buzzer,0);
}

bool bootPendingVerified(const char*targetLabel){
    RuntimeRecord verify{};
    if(!app.runtimeStore.load(verify)||verify.phase!=PendingPhase::BootPending||
       std::strcmp(verify.operation.messageId,current.commandId)!=0||
       std::strcmp(verify.targetVersion,current.version)!=0||
       std::strcmp(verify.firmwareSha256,current.sha256)!=0||
       std::strcmp(verify.targetPartition,targetLabel)!=0)return false;
    const esp_partition_t*next=esp_ota_get_boot_partition();
    return next&&std::strcmp(next->label,targetLabel)==0;
}

void task(void*){
    OtaManager manager;
    if(xQueueReceive(app.otaRequestQueue,&current,pdMS_TO_TICKS(1000))==pdTRUE){
        RuntimeSnapshot snapshot{};app.copySnapshot(snapshot);
        if(snapshot.solenoidOpen||snapshot.state!=MachineState::Idle){
            failed(OtaResultCode::StatePersistFailed,"Invariant OTA gagal: FSM harus idle dan valve closed.");
        }else if(!persistPhase(PendingPhase::OtaDownloading)){
            failed(OtaResultCode::StatePersistFailed,"Phase ota_downloading gagal dipersist; download tidak dimulai.");
        }else{
            lastPercent=0;lastDisplayPercent=255;lastProgressMs=0;
            updateOtaDisplay(OtaDisplayPhase::Downloading,0,current.sizeBytes,0);
            BuzzerRequest start{BuzzerPattern::OtaStart,45};xQueueSend(app.buzzerQueue,&start,0);
            const OtaResultCode result=manager.perform(current,progress,beginVerifying);
            if(result!=OtaResultCode::Success){
                failed(result,result==OtaResultCode::DownloadTimeout?
                    "Download OTA tidak menerima byte baru selama 30 detik.":nullptr);
            }else{
                const char*targetLabel=manager.targetPartitionLabel();
                if(!persistPhase(PendingPhase::BootPending,targetLabel)||!bootPendingVerified(targetLabel)){
                    const esp_err_t rollback=esp_ota_set_boot_partition(esp_ota_get_running_partition());
                    if(rollback!=ESP_OK)app.storageFaultLatched=true;
                    failed(OtaResultCode::StatePersistFailed,
                           "Boot-pending/readback gagal; boot partition dikembalikan ke firmware aktif.");
                }else{
                    queueEvent(EventRequestType::OtaDownloaded);
                    BuzzerRequest done{BuzzerPattern::OtaSuccess,65};xQueueSend(app.buzzerQueue,&done,0);
                    updateOtaDisplay(OtaDisplayPhase::Restarting,current.sizeBytes,current.sizeBytes,100);
                    vTaskDelay(pdMS_TO_TICKS(current.rebootDelayMs));
                    esp_restart();
                }
            }
        }
    }
    otaHandle=nullptr;vTaskDelete(nullptr);
}
}

bool startOtaTask(){
    if(otaHandle!=nullptr)return false;
    return xTaskCreatePinnedToCore(task,"OtaTask",taskcfg::OTA_STACK,nullptr,
                                  taskcfg::OTA_PRIORITY,&otaHandle,taskcfg::OTA_CORE)==pdPASS;
}
