#pragma once
#include "protocol_types.h"
#include <atomic>

enum class PendingPhase : uint8_t { None, Active, RestartRequested, RestartArmed, OtaPrecheck, OtaDownloading, OtaVerifying, BootPending };
struct RuntimeRecord {
    ActiveOperation operation{};
    PendingPhase phase=PendingPhase::None;
    char previousBootId[37]{};
    char targetVersion[24]{};
    char previousVersion[24]{};
    char firmwareId[37]{};
    char firmwareSha256[65]{};
    char targetPartition[17]{};
    char operationReason[120]{};
    bool pressureFaultLatched=false;
    char pressureFaultCode[40]{};
    float tripPressureMbar=0.0F;
    uint32_t tripUptimeMs=0;
    char lastMeasurementBootId[37]{};
    char lastMeasurementId[37]{};
    uint32_t lastMeasurementUptimeMs=0;
    char lastMeasurementAt[30]{};
    bool lastMeasurementTimeValid=false;
    float lastMeasurementNitrogenPercent=0.0F;
    char lastMeasurementQuality[12]{};
};

class RuntimeStore {
public:
    bool begin();
    bool load(RuntimeRecord& output);
    // Atomic read-modify-write APIs keep operation, safety and measurement
    // fields from overwriting each other when different tasks update NVS.
    bool saveOperation(const RuntimeRecord& value);
    bool setPressureFault(bool latched,const char* code,float pressure,uint32_t uptimeMs);
    bool healthy() const { return healthy_; }
    bool clearOperation();
    bool recordMeasurement(const char* messageId,const char* bootId,uint32_t uptimeMs,
                           const char* occurredAt,bool timeValid,float nitrogenPercent,
                           const char* quality);
    bool measurementCount(uint32_t& output) const;
private:
    std::atomic<bool> healthy_{false};
    std::atomic<bool> measurementCounterHealthy_{false};
    std::atomic<uint32_t> measurementCount_{0};
};
