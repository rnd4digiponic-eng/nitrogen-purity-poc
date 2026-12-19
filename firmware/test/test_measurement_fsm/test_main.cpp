#include <unity.h>
#include "control/machine_fsm.h"
void test_measurement_path(){MachineFsm f;TEST_ASSERT_TRUE(f.transition(MachineState::Idle));TEST_ASSERT_TRUE(f.transition(MachineState::MeasurementPrecheck));TEST_ASSERT_TRUE(f.transition(MachineState::MeasurementSampling));TEST_ASSERT_TRUE(f.transition(MachineState::MeasurementFinalizing));TEST_ASSERT_TRUE(f.transition(MachineState::Idle));}
void test_invalid_transition(){MachineFsm f;TEST_ASSERT_FALSE(f.transition(MachineState::MeasurementSampling));}
int main(){UNITY_BEGIN();RUN_TEST(test_measurement_path);RUN_TEST(test_invalid_transition);return UNITY_END();}
