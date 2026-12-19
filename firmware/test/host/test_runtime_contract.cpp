#include "protocol/recovery_contract.h"
#include "protocol_types.h"
#include "task_config.h"

#include <cassert>
#include <cstring>
#include <iostream>

int main(){
    static_assert(taskcfg::CONTROL_STACK>=7168U,"ControlTask stack regression");
    static_assert(taskcfg::APPLICATION_STACK>=18432U,"ApplicationTask stack regression");
    static_assert(sizeof(ControlResult)<=672U,"ControlResult queue object exceeded reviewed bound");
    assert(std::strcmp(recoveryInterruptedPhase(OperationType::Measurement,PendingPhase::Active),"measurement_active")==0);
    assert(std::strcmp(recoveryInterruptedPhase(OperationType::Stream,PendingPhase::Active),"stream_active")==0);
    assert(std::strcmp(recoveryInterruptedPhase(OperationType::CalibrationAuto,PendingPhase::Active),"calibration_sampling")==0);
    assert(std::strcmp(recoveryInterruptedPhase(OperationType::WifiUpdate,PendingPhase::Active),"wifi_verifying")==0);
    assert(std::strcmp(recoveryInterruptedPhase(OperationType::Restart,PendingPhase::RestartRequested),"restart_requested")==0);
    assert(std::strcmp(recoveryInterruptedPhase(OperationType::Ota,PendingPhase::OtaDownloading),"ota_downloading")==0);
    std::cout<<"runtime_contract: stack budgets and recovery phases passed\n";
    return 0;
}
