#pragma once
#include <stdint.h>
#include <stddef.h>
#include <string.h>
#include "sensor_types.h"
#include "config_types.h"

struct CommandPayloadHash {
    uint8_t bytes[32]{};
};

inline bool commandPayloadHashEqual(const CommandPayloadHash& left,const CommandPayloadHash& right) {
    return memcmp(left.bytes,right.bytes,sizeof(left.bytes))==0;
}

inline bool commandPayloadHashEmpty(const CommandPayloadHash& value) {
    uint8_t combined=0;
    for(uint8_t byte:value.bytes) combined|=byte;
    return combined==0;
}

enum class TopicKind : uint8_t { Command, Response, Event };
enum class ResponseStatus : uint8_t { Accepted, Completed, Rejected, Failed };

enum class CommandType : uint8_t {
    DevicePing,
    DeviceSnapshotRead,
    DeviceRestart,
    MeasurementStart,
    MeasurementCancel,
    SensorRead,
    SensorStreamStart,
    SensorStreamStop,
    ConfigRead,
    ConfigUpdate,
    WifiConfigRead,
    WifiConfigUpdate,
    CalibrationAutoStart,
    CalibrationManualApply,
    FaultReset,
    FirmwareUpdate,
    Unknown
};

enum class MachineState : uint8_t {
    Booting,
    Idle,
    MeasurementPrecheck,
    MeasurementSampling,
    MeasurementFinalizing,
    CalibrationPrecheck,
    CalibrationSampling,
    OtaPrecheck,
    OtaDownloading,
    OtaVerifying,
    Restarting,
    Error
};

enum class OperationType : uint8_t {
    None,
    Measurement,
    Stream,
    CalibrationAuto,
    WifiUpdate,
    Ota,
    Restart
};

enum class ControlAction : uint8_t {
    StartMeasurement,
    CancelMeasurement,
    StartStream,
    StopStream,
    StartAutoCalibration,
    ResetFault,
    PrepareOta,
    PrepareRestart,
    TerminalPersisted
};

namespace faultmask {
static constexpr uint8_t Pressure = 0x01;
static constexpr uint8_t Sensor = 0x02;
static constexpr uint8_t All = Pressure | Sensor;
}

enum class ControlResultType : uint8_t {
    Accepted,
    ProgressSample,
    Completed,
    Rejected,
    Failed,
    StateChanged,
    AlarmRaised,
    AlarmCleared,
    SensorConnectionLost,
    SensorConnectionRestored,
    SensorError
};

enum class BuzzerPattern : uint8_t {
    Boot,
    WifiConnected,
    MqttConnected,
    WifiDisconnected,
    MqttDisconnected,
    CommandValid,
    InvalidCommand,
    PressureWarning,
    CriticalAlarm,
    OverpressureTrip,
    MeasurementDone,
    MeasurementFailed,
    CalibrationDone,
    OtaStart,
    OtaSuccess,
    OtaFailed
};

struct InboundMqttMessage {
    uint8_t poolIndex = 0;
    uint16_t length = 0;
    TopicKind kind = TopicKind::Command;
};

struct OutboundMqttMessage {
    uint8_t poolIndex = 0;
    uint16_t length = 0;
    TopicKind kind = TopicKind::Response;
    uint8_t qos = 1;
    bool retained = false;
    bool mandatory = false;
    char messageId[37]{};
    // device.booted is the only V1 event that is retried from an immutable
    // RAM object until QoS-1 PUBACK. It is deliberately never written to the
    // persistent outbox.
    bool retryInRam = false;
    bool bootEvent = false;
};

enum class EventRequestType : uint8_t {
    WifiConnected,
    WifiDisconnected,
    MqttDisconnected,
    MqttConnected,
    DeviceOnline,
    DeviceBooted,
    OtaProgress,
    OtaDownloaded
};

// Core 0 tasks submit bounded typed data. ApplicationTask on Core 1 owns UUID
// generation, event sequence allocation, ArduinoJson, and final serialization.
struct EventRequest {
    EventRequestType type = EventRequestType::WifiConnected;
    uint32_t occurredUptimeMs = 0;
    uint32_t connectionSequence = 0;
    uint32_t valueA = 0;
    uint32_t valueB = 0;
    int32_t signedValue = 0;
    uint8_t percent = 0;
    bool flag = false;
    char slot[12]{};
    char ssid[33]{};
    char ipAddress[16]{};
    char reason[40]{};
    char commandId[37]{};
    char entityId[37]{};
};

struct LwtBuildRequest {
    uint32_t registeredUptimeMs = 0;
    uint32_t connectionSequence = 0;
};

struct LwtPayload {
    uint32_t connectionSequence = 0;
    uint16_t length = 0;
    char json[512]{};
};

// Bit masks keep section selection bounded and allocation-free on ESP32.
namespace snapshotsection {
constexpr uint16_t Identity        = 1U << 0;
constexpr uint16_t Connectivity    = 1U << 1;
constexpr uint16_t Fsm             = 1U << 2;
constexpr uint16_t Sensor          = 1U << 3;
constexpr uint16_t LastMeasurement = 1U << 4;
constexpr uint16_t Calibration     = 1U << 5;
constexpr uint16_t Config          = 1U << 6;
constexpr uint16_t Firmware        = 1U << 7;
constexpr uint16_t Memory          = 1U << 8;
constexpr uint16_t Faults          = 1U << 9;
constexpr uint16_t All             = (1U << 10) - 1U;
}

namespace configsection {
constexpr uint16_t Measurement = 1U << 0;
constexpr uint16_t Stability   = 1U << 1;
constexpr uint16_t Calibration = 1U << 2;
constexpr uint16_t Sensor      = 1U << 3;
constexpr uint16_t Pressure    = 1U << 4;
constexpr uint16_t Buzzer      = 1U << 5;
constexpr uint16_t Time        = 1U << 6;
constexpr uint16_t Mqtt        = 1U << 7;
constexpr uint16_t All         = (1U << 8) - 1U;
}

struct ParsedCommand {
    CommandType type = CommandType::Unknown;
    char messageId[37]{};
    char name[40]{};
    char issuedAt[30]{};
    char expiresAt[30]{};
    uint32_t timeoutMs = 0;
    uint32_t intervalMs = 0;
    uint32_t durationMs = 0;
    uint32_t maxAgeMs = 0;
    uint32_t verifyTimeoutMs = 0;
    uint32_t rebootDelayMs = 0;
    uint32_t expectedRevision = 0;
    uint32_t sizeBytes = 0;
    uint16_t maxSamples = 0;
    uint16_t sectionMask = 0;
    float factor = 0.0F;
    float targetOxygenPercent = 0.0F;
    float lastMeasurementAgeHours = 0.0F;
    bool emitSamples = false;
    bool includePasswords = false;
    bool acknowledgeAmbient = false;
    bool allowDowngrade = false;
    bool enabled = false;
    uint8_t faultResetMask = 0;
    char targetOperationId[37]{};
    char reason[120]{};
    char slot[12]{};
    char ssid[33]{};
    char password[65]{};
    char firmwareId[37]{};
    char version[24]{};
    char url[512]{};
    char sha256[65]{};
};

struct ControlCommand {
    ControlAction action = ControlAction::StartMeasurement;
    char messageId[37]{};
    char name[40]{};
    char targetOperationId[37]{};
    char reason[120]{};
    uint32_t timeoutMs = 0;
    uint32_t intervalMs = 0;
    uint32_t durationMs = 0;
    uint16_t maxSamples = 0;
    bool emitSamples = false;
    uint8_t faultResetMask = 0;
    float targetOxygenPercent = 0.0F;
    float lastMeasurementAgeHours = 0.0F;
    CommandPayloadHash commandHash{};
};

struct ControlResult {
    ControlResultType type = ControlResultType::Failed;
    char messageId[37]{};
    char name[40]{};
    char relatedMessageId[37]{};
    char code[40]{};
    char reason[120]{};
    char slot[12]{};
    char rawFrame[128]{};
    char firmwareId[37]{};
    char previousVersion[24]{};
    char targetVersion[24]{};
    char pressureFaultCode[40]{};
    MachineState fromState = MachineState::Booting;
    MachineState toState = MachineState::Booting;
    SensorSample sample{};
    StabilityMetrics stability{};
    uint32_t startedUptimeMs = 0;
    uint32_t durationMs = 0;
    uint32_t intervalMs = 0;
    uint16_t sampleCount = 0;
    float calibrationFactor = 1.0F;
    float nitrogenPercent = 0.0F;
    float lastMeasurementAgeHours = 0.0F;
    bool solenoidOpen = false;
    bool flowStarted = false;
    bool recoveryTerminal = false;
    bool clearedPressure = false;
    bool clearedSensor = false;
    bool remainingPressure = false;
    bool remainingSensor = false;
    CommandPayloadHash commandHash{};
};

struct BuzzerRequest {
    BuzzerPattern pattern = BuzzerPattern::CommandValid;
    uint8_t priority = 0;
};

struct OtaRequest {
    char commandId[37]{};
    char firmwareId[37]{};
    char version[24]{};
    char url[512]{};
    char sha256[65]{};
    uint32_t sizeBytes = 0;
    uint32_t rebootDelayMs = 0;
    bool allowDowngrade = false;
    CommandPayloadHash commandHash{};
};

struct WifiUpdateRequest {
    char commandId[37]{};
    char slot[12]{};
    WifiConfigRecord candidate{};
    uint32_t verifyTimeoutMs = 0;
    CommandPayloadHash commandHash{};
};

struct ActiveOperation {
    OperationType type = OperationType::None;
    char messageId[37]{};
    char name[40]{};
    uint32_t startedUptimeMs = 0;
    uint32_t timeoutMs = 0;
    uint32_t intervalMs = 0;
    uint32_t lastEmitUptimeMs = 0;
    uint16_t maxSamples = 0;
    uint16_t sentSamples = 0;
    bool emitSamples = false;
    CommandPayloadHash commandHash{};
};

inline const char* responseStatusName(ResponseStatus value) {
    switch (value) {
        case ResponseStatus::Accepted: return "accepted";
        case ResponseStatus::Completed: return "completed";
        case ResponseStatus::Rejected: return "rejected";
        case ResponseStatus::Failed: return "failed";
    }
    return "failed";
}
