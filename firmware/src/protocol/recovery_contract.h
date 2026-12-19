#pragma once

#include "storage/runtime_store.h"

// Stable textual phase used by the DEVICE_REBOOTED_DURING_OPERATION terminal.
// Active is refined by operation type because the persisted enum deliberately
// remains compact and cannot describe each operation-specific phase itself.
inline const char* recoveryInterruptedPhase(OperationType type,PendingPhase phase){
    switch(phase){
        case PendingPhase::Active:
            switch(type){
                case OperationType::Measurement:return "measurement_active";
                case OperationType::Stream:return "stream_active";
                case OperationType::CalibrationAuto:return "calibration_sampling";
                case OperationType::WifiUpdate:return "wifi_verifying";
                default:return "active";
            }
        case PendingPhase::RestartRequested:return "restart_requested";
        case PendingPhase::RestartArmed:return "restart_armed";
        case PendingPhase::OtaPrecheck:return "ota_precheck";
        case PendingPhase::OtaDownloading:return "ota_downloading";
        case PendingPhase::OtaVerifying:return "ota_verifying";
        case PendingPhase::BootPending:return "boot_pending";
        case PendingPhase::None:return "none";
    }
    return "unknown";
}
