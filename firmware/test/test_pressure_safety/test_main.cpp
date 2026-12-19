#include <unity.h>
#include "control/pressure_safety.h"
SensorSample sample(float p,uint32_t t){SensorSample s{};s.valid=true;s.pressureMbar=p;s.capturedUptimeMs=t;return s;}
void test_boundaries(){PressureSafety p;p.configure(PressureSafetyConfig{});TEST_ASSERT_EQUAL(static_cast<int>(PressureDecision::Safe),static_cast<int>(p.evaluate(sample(1099,0),true,0)));TEST_ASSERT_EQUAL(static_cast<int>(PressureDecision::WarningRaised),static_cast<int>(p.evaluate(sample(1100,1000),true,1000)));TEST_ASSERT_EQUAL(static_cast<int>(PressureDecision::Trip),static_cast<int>(p.evaluate(sample(1150,2000),true,2000)));TEST_ASSERT_TRUE(p.tripLatched());}
void test_clear_window(){PressureSafety p;p.configure(PressureSafetyConfig{});p.evaluate(sample(1150,0),true,0);p.evaluate(sample(1050,1000),false,1000);p.evaluate(sample(1050,10999),false,10999);TEST_ASSERT_FALSE(p.resetEligible());p.evaluate(sample(1050,11000),false,11000);TEST_ASSERT_TRUE(p.resetEligible());p.clearLatch();TEST_ASSERT_FALSE(p.tripLatched());}
void test_invalid_during_flow(){PressureSafety p;p.configure(PressureSafetyConfig{});TEST_ASSERT_EQUAL(static_cast<int>(PressureDecision::InvalidDuringFlow),static_cast<int>(p.evaluateInvalid(true)));}
int main(){UNITY_BEGIN();RUN_TEST(test_boundaries);RUN_TEST(test_clear_window);RUN_TEST(test_invalid_during_flow);return UNITY_END();}
