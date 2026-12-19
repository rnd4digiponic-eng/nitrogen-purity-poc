#include "tasks/lcd_debug_task.h"

#include "app/app_context.h"
#include "app_version.h"
#include "diagnostics/structured_log.h"
#include "drivers/lcd_boot_probe.h"
#include "drivers/lcd_debug.h"
#include "task_config.h"
#include "ui/lcd_renderer.h"

#include <Arduino.h>
#include <atomic>
#include <cstring>

namespace {
LcdDebug lcd;
struct LcdTaskWorkspace {
    RuntimeSnapshot snapshot{};
    AppConfig config{};
    LcdViewModel view{};
    LcdFrame frame{};
};
LcdTaskWorkspace workspace;
std::atomic<uint32_t> minimumFreeStackBytes{0};
constexpr uint32_t LCD_POWER_SETTLE_MS = 50;
constexpr uint32_t LCD_PROBE_INTERVAL_MS = 100;
constexpr uint32_t LCD_CAROUSEL_MS = 2000;

void populateViewModel(const RuntimeSnapshot& snapshot,uint32_t nowMs,uint64_t uptimeMs,LcdViewModel& view){
    // GCC 8.4 used by Arduino-ESP32 does not accept an untyped braced
    // assignment for this aggregate. Use an explicit value-initialized
    // temporary so host and target toolchains behave identically.
    view=LcdViewModel{};
    view.state=snapshot.state;view.operation=snapshot.operation;
    view.sensor=snapshot.sensor;view.measurementMean=snapshot.measurementMean;
    view.measurementStability=snapshot.measurementStability;
    view.calibrationStability=snapshot.calibrationStability;
    view.notice=snapshot.displayNotice;view.ota=snapshot.otaDisplay;
    view.nowMs=nowMs;view.uptimeMs=uptimeMs;view.measurementSampleCount=snapshot.measurementSampleCount;
    view.calibrationIdleHours=snapshot.calibrationIdleHours;
    view.solenoidOpen=snapshot.solenoidOpen;
    view.wifiConnected=snapshot.wifiConnected;view.wifiConnecting=snapshot.wifiConnecting;
    view.mqttConnected=snapshot.mqttConnected;view.mqttConnecting=snapshot.mqttConnecting;
    view.timeValid=snapshot.timeValid;view.rssiDbm=snapshot.rssiDbm;
    view.wifiAttempt=snapshot.wifiAttempt;view.mqttAttempt=snapshot.mqttAttempt;
    view.wifiRetryMs=snapshot.wifiRetryMs;view.mqttRetryMs=snapshot.mqttRetryMs;
    view.pressureFaultLatched=snapshot.pressureFaultLatched;
    view.pressureWarningActive=snapshot.pressureWarningActive;
    view.pressureResetEligible=snapshot.pressureResetEligible;
    view.sensorFaultLatched=snapshot.sensorFaultLatched;
    view.storageFaultLatched=app.storageFaultLatched.load();
    view.freeHeapBytes=ESP.getFreeHeap();view.minimumFreeHeapBytes=ESP.getMinFreeHeap();
    view.completedMeasurementCountValid=app.runtimeStore.measurementCount(view.completedMeasurementCount);
    view.outboxCount=app.outboxStore.count();
    view.activeAlarmCount=static_cast<uint8_t>((snapshot.pressureFaultLatched?1U:0U)+
                                               (snapshot.pressureWarningActive?1U:0U)+
                                               (snapshot.sensorFaultLatched?1U:0U)+
                                               (view.storageFaultLatched?1U:0U));
    std::strncpy(view.pressureFaultCode,snapshot.pressureFaultCode,sizeof(view.pressureFaultCode)-1);
    std::strncpy(view.wifiSlot,snapshot.activeWifiSlot,sizeof(view.wifiSlot)-1);
    std::strncpy(view.wifiSsid,snapshot.activeWifiSsid,sizeof(view.wifiSsid)-1);
    std::strncpy(view.ipAddress,snapshot.ipAddress,sizeof(view.ipAddress)-1);
    std::strncpy(view.firmwareVersion,FIRMWARE_VERSION,sizeof(view.firmwareVersion)-1);
    std::strncpy(view.hardwareId,app.hardwareId,sizeof(view.hardwareId)-1);
}

uint32_t screenKey(const LcdViewModel& view){
    return static_cast<uint32_t>(LcdRenderer::screen(view))|
           (static_cast<uint32_t>(view.state)<<8U)|
           (static_cast<uint32_t>(view.notice.type)<<16U)|
           (static_cast<uint32_t>(view.ota.phase)<<24U);
}

void task(void*){
    lcd.begin();
    vTaskDelay(pdMS_TO_TICKS(LCD_POWER_SETTLE_MS));
    const bool detected=lcdboot::detect(
        [](){return lcd.detect();},
        [](){vTaskDelay(pdMS_TO_TICKS(LCD_PROBE_INTERVAL_MS));}
    );
    if(!detected){
        StructuredLog::warning("lcd","LCD_NOT_DETECTED");
        vTaskDelete(nullptr);
        return;
    }
    lcd.initialize();
    uint32_t lastCarousel=millis();
    uint32_t previousScreenKey=UINT32_MAX;
    uint32_t previousTickMs=lastCarousel;
    uint64_t uptimeMs=lastCarousel;
    uint8_t page=0;
    TickType_t lastWake=xTaskGetTickCount();
    for(;;){
        if(app.copySnapshot(workspace.snapshot)&&app.copyConfig(workspace.config)){
            const uint32_t nowMs=millis();
            uptimeMs+=static_cast<uint32_t>(nowMs-previousTickMs);previousTickMs=nowMs;
            populateViewModel(workspace.snapshot,nowMs,uptimeMs,workspace.view);
            const uint32_t key=screenKey(workspace.view);
            if(key!=previousScreenKey){
                previousScreenKey=key;page=0;lastCarousel=workspace.view.nowMs;
            }else{
                const uint32_t elapsed=static_cast<uint32_t>(workspace.view.nowMs-lastCarousel);
                const uint32_t steps=elapsed/LCD_CAROUSEL_MS;
                if(steps>0){
                    page=static_cast<uint8_t>((page+steps)%8U);
                    lastCarousel+=steps*LCD_CAROUSEL_MS;
                }
            }
            LcdRenderer::render(workspace.view,workspace.config,page,workspace.frame);
            for(uint8_t row=0;row<4;++row)lcd.renderLine(row,workspace.frame.lines[row]);
        }
        minimumFreeStackBytes.store(static_cast<uint32_t>(uxTaskGetStackHighWaterMark(nullptr)),
                                    std::memory_order_relaxed);
        vTaskDelayUntil(&lastWake,pdMS_TO_TICKS(250));
    }
}
}

uint32_t lcdStackHighWaterMarkBytes(){
    return minimumFreeStackBytes.load(std::memory_order_relaxed);
}

bool startLcdDebugTask(){
#if ENABLE_LCD_SUPPORT
    TaskHandle_t handle=nullptr;
    return xTaskCreatePinnedToCore(task,"LcdDebugTask",taskcfg::LCD_STACK,nullptr,
                                  taskcfg::LCD_PRIORITY,&handle,taskcfg::LCD_CORE)==pdPASS;
#else
    return true;
#endif
}
