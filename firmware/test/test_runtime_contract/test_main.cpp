#include <unity.h>

#include "protocol/recovery_contract.h"
#include "protocol_types.h"
#include "task_config.h"

namespace {
void test_stack_budget_covers_hil_regression(){
    TEST_ASSERT_GREATER_OR_EQUAL_UINT32(7168U,taskcfg::CONTROL_STACK);
    TEST_ASSERT_GREATER_OR_EQUAL_UINT32(18432U,taskcfg::APPLICATION_STACK);
    TEST_ASSERT_LESS_OR_EQUAL_UINT32(672U,sizeof(ControlResult));
}

void test_recovery_phase_is_operation_specific(){
    TEST_ASSERT_EQUAL_STRING("measurement_active",recoveryInterruptedPhase(OperationType::Measurement,PendingPhase::Active));
    TEST_ASSERT_EQUAL_STRING("stream_active",recoveryInterruptedPhase(OperationType::Stream,PendingPhase::Active));
    TEST_ASSERT_EQUAL_STRING("calibration_sampling",recoveryInterruptedPhase(OperationType::CalibrationAuto,PendingPhase::Active));
    TEST_ASSERT_EQUAL_STRING("wifi_verifying",recoveryInterruptedPhase(OperationType::WifiUpdate,PendingPhase::Active));
    TEST_ASSERT_EQUAL_STRING("restart_requested",recoveryInterruptedPhase(OperationType::Restart,PendingPhase::RestartRequested));
    TEST_ASSERT_EQUAL_STRING("ota_downloading",recoveryInterruptedPhase(OperationType::Ota,PendingPhase::OtaDownloading));
}
}

int main(int,char**){
    UNITY_BEGIN();
    RUN_TEST(test_stack_budget_covers_hil_regression);
    RUN_TEST(test_recovery_phase_is_operation_specific);
    return UNITY_END();
}
