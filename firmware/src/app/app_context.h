#pragma once
#include <Arduino.h>
#include <atomic>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/semphr.h>
#include <freertos/event_groups.h>
#include "build_config.h"
#include "protocol_types.h"
#include "config_types.h"
#include "sensor_types.h"
#include "display_types.h"
#include "drivers/solenoid_driver.h"
#include "drivers/buzzer_driver.h"
#include "storage/config_store.h"
#include "storage/wifi_store.h"
#include "storage/calibration_store.h"
#include "storage/dedup_store.h"
#include "storage/outbox_store.h"
#include "storage/runtime_store.h"

struct RuntimeSnapshot {
    MachineState state=MachineState::Booting;
    ActiveOperation operation{};
    SensorSample sensor{};
    SensorSample measurementMean{};
    StabilityMetrics measurementStability{};
    StabilityMetrics calibrationStability{};
    DisplayNotice displayNotice{};
    OtaDisplayStatus otaDisplay{};
    uint16_t measurementSampleCount=0;
    float calibrationIdleHours=0.0F;
    bool solenoidOpen=false;
    bool wifiConnected=false;
    bool wifiConnecting=false;
    bool mqttConnected=false;
    bool mqttConnecting=false;
    bool timeValid=false;
    bool pressureFaultLatched=false;
    bool pressureWarningActive=false;
    bool pressureResetEligible=false;
    uint32_t pressureSafeDurationMs=0;
    bool sensorFaultLatched=false;
    char pressureFaultCode[40]{};
    bool recoveryPending=false;
    uint32_t connectionSequence=0;
    uint32_t eventSequence=0;
    int8_t rssiDbm=0;
    uint8_t wifiAttempt=0;
    uint8_t mqttAttempt=0;
    uint32_t wifiRetryMs=0;
    uint32_t mqttRetryMs=0;
    char activeWifiSlot[12]="none";
    char activeWifiSsid[33]{};
    char ipAddress[16]="0.0.0.0";
};

class AppContext {
public:
    bool begin();
    int acquireInbound();
    void releaseInbound(uint8_t index);
    char* inboundBuffer(uint8_t index);
    int acquireOutbound();
    void releaseOutbound(uint8_t index);
    char* outboundBuffer(uint8_t index);
    bool copySnapshot(RuntimeSnapshot& output);
    void updateControlSnapshot(const RuntimeSnapshot& input);
    void updateNetworkSnapshot(const RuntimeSnapshot& input);
    void setDisplayNotice(const DisplayNotice& notice);
    void setOtaDisplay(const OtaDisplayStatus& status);
    void clearOtaDisplay();
    void setRecoveryPending(bool pending);
    void setRecoveryTerminal(const char* messageId);
    void acknowledgeRecovery(const char* messageId);
    uint32_t nextEventSequence();
    void markBootEventAcknowledged();
    bool bootEventAcknowledged() const;
    void markSystemReady();
    bool systemReady() const;
    bool copyConfig(AppConfig& output);
    void replaceConfig(const AppConfig& value);
    uint32_t configGeneration() const;
    bool copyWifiConfig(WifiConfigRecord& output);
    void replaceWifiConfig(const WifiConfigRecord& value);
    uint32_t wifiGeneration() const;

    QueueHandle_t inboundQueue=nullptr;
    QueueHandle_t outboundQueue=nullptr;
    QueueHandle_t sensorSampleQueue=nullptr;
    QueueHandle_t sensorSafetyQueue=nullptr;
    QueueHandle_t controlCommandQueue=nullptr;
    QueueHandle_t controlResultQueue=nullptr;
    QueueHandle_t buzzerQueue=nullptr;
    QueueHandle_t otaRequestQueue=nullptr;
    QueueHandle_t wifiUpdateQueue=nullptr;
    QueueHandle_t ntpRequestQueue=nullptr;
    QueueHandle_t eventRequestQueue=nullptr;
    QueueHandle_t lwtBuildRequestQueue=nullptr;
    QueueHandle_t lwtPayloadQueue=nullptr;
    SemaphoreHandle_t snapshotMutex=nullptr;
    SemaphoreHandle_t configMutex=nullptr;
    SemaphoreHandle_t wifiConfigMutex=nullptr;

    AppConfig config{};
    WifiConfigRecord wifiConfig{};
    CalibrationRecord calibration{};
    ConfigStore configStore{};
    WifiStore wifiStore{};
    CalibrationStore calibrationStore{};
    DedupStore dedupStore{};
    OutboxStore outboxStore{};
    RuntimeStore runtimeStore{};
    SolenoidDriver solenoid{};
    BuzzerDriver buzzer{};
    char hardwareId[13]{};
    char bootId[37]{};
    // Cross-core fail-closed flag. Only ControlTask may change valve output.
    std::atomic<bool> storageFaultLatched{false};
    std::atomic<bool> bootEventAcked{false};
    std::atomic<bool> systemReadyFlag{false};
    std::atomic<uint32_t> configGenerationCounter{1};
    std::atomic<uint32_t> wifiGenerationCounter{1};
private:
    char inboundPool_[buildcfg::INBOUND_POOL_COUNT][buildcfg::MQTT_MAX_PAYLOAD+1]{};
    char outboundPool_[buildcfg::OUTBOUND_POOL_COUNT][buildcfg::MQTT_MAX_PAYLOAD+1]{};
    bool inboundUsed_[buildcfg::INBOUND_POOL_COUNT]{};
    bool outboundUsed_[buildcfg::OUTBOUND_POOL_COUNT]{};
    portMUX_TYPE poolMux_=portMUX_INITIALIZER_UNLOCKED;
    RuntimeSnapshot snapshot_{};
    char recoveryTerminalId_[37]{};
};

extern AppContext app;
