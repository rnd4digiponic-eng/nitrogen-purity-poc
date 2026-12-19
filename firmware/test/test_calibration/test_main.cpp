#include <unity.h>
#include "control/calibration_engine.h"
void test_auto_formula(){CalibrationConfig c{};auto r=CalibrationEngine::calculateAuto(19.62F,20.95F,1.0F,c);TEST_ASSERT_TRUE(r.valid);TEST_ASSERT_FLOAT_WITHIN(0.00001F,20.95F/19.62F,r.newFactor);}
void test_auto_rejects_nonambient(){CalibrationConfig c{};auto r=CalibrationEngine::calculateAuto(10.0F,20.95F,1.0F,c);TEST_ASSERT_FALSE(r.valid);}
void test_manual_range(){TEST_ASSERT_TRUE(CalibrationEngine::validateManual(1.1F,1.0F).valid);TEST_ASSERT_FALSE(CalibrationEngine::validateManual(2.0F,1.0F).valid);}
int main(){UNITY_BEGIN();RUN_TEST(test_auto_formula);RUN_TEST(test_auto_rejects_nonambient);RUN_TEST(test_manual_range);return UNITY_END();}
