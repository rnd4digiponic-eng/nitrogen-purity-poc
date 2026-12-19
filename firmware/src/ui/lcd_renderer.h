#pragma once

#include <stdint.h>
#include "config_types.h"
#include "display_types.h"
#include "protocol_types.h"

struct LcdFrame {
    char lines[4][21]{};
};

struct LcdViewModel {
    MachineState state = MachineState::Booting;
    ActiveOperation operation{};
    SensorSample sensor{};
    SensorSample measurementMean{};
    StabilityMetrics measurementStability{};
    StabilityMetrics calibrationStability{};
    DisplayNotice notice{};
    OtaDisplayStatus ota{};
    uint32_t nowMs = 0;
    uint64_t uptimeMs = 0;
    uint32_t wifiRetryMs = 0;
    uint32_t mqttRetryMs = 0;
    uint32_t freeHeapBytes = 0;
    uint32_t minimumFreeHeapBytes = 0;
    uint32_t completedMeasurementCount = 0;
    uint16_t measurementSampleCount = 0;
    uint16_t outboxCount = 0;
    uint8_t activeAlarmCount = 0;
    uint8_t wifiAttempt = 0;
    uint8_t mqttAttempt = 0;
    int8_t rssiDbm = 0;
    float calibrationIdleHours = 0.0F;
    bool solenoidOpen = false;
    bool wifiConnected = false;
    bool wifiConnecting = false;
    bool mqttConnected = false;
    bool mqttConnecting = false;
    bool timeValid = false;
    bool pressureFaultLatched = false;
    bool pressureWarningActive = false;
    bool pressureResetEligible = false;
    bool sensorFaultLatched = false;
    bool storageFaultLatched = false;
    bool completedMeasurementCountValid = false;
    char pressureFaultCode[40]{};
    char wifiSlot[12] = "none";
    char wifiSsid[33]{};
    char ipAddress[16] = "0.0.0.0";
    char firmwareVersion[24]{};
    char hardwareId[13]{};
};

enum class LcdScreen : uint8_t {
    Error,
    PressureTrip,
    PressureWarning,
    Ota,
    Notice,
    Measurement,
    Calibration,
    Boot,
    WifiConnecting,
    MqttConnecting,
    Stream,
    Idle
};

class LcdRenderer {
public:
    static LcdScreen screen(const LcdViewModel& view);
    static void render(const LcdViewModel& view,const AppConfig& config,uint8_t page,LcdFrame& frame);
};
