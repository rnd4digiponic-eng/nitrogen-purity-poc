#include <unity.h>
#include "protocol/error_retry_policy.h"

namespace {
void test_operation_target_policy(){
    TEST_ASSERT_FALSE(controlErrorRetryable(errors::OPERATION_ID_MISMATCH));
    TEST_ASSERT_TRUE(controlErrorRetryable(errors::OPERATION_NOT_ACTIVE));
}

void test_transient_control_policy(){
    TEST_ASSERT_TRUE(controlErrorRetryable(errors::DEVICE_BUSY));
    TEST_ASSERT_TRUE(controlErrorRetryable(errors::MEASUREMENT_CANCELLED));
    TEST_ASSERT_TRUE(controlErrorRetryable(errors::MEASUREMENT_STABILITY_TIMEOUT));
    TEST_ASSERT_TRUE(controlErrorRetryable(errors::PRESSURE_NOT_SAFE_TO_START));
    TEST_ASSERT_TRUE(controlErrorRetryable(errors::PRESSURE_NOT_SAFE_TO_RESET));
}

void test_safety_and_unknown_default_false(){
    TEST_ASSERT_FALSE(controlErrorRetryable(errors::PRESSURE_OVER_LIMIT));
    TEST_ASSERT_FALSE(controlErrorRetryable(errors::PRESSURE_SENSOR_INVALID_DURING_FLOW));
    TEST_ASSERT_FALSE(controlErrorRetryable(errors::DEVICE_REBOOTED_DURING_OPERATION));
    TEST_ASSERT_FALSE(controlErrorRetryable("INTERNAL_ERROR"));
}
}

int main(int,char**){
    UNITY_BEGIN();
    RUN_TEST(test_operation_target_policy);
    RUN_TEST(test_transient_control_policy);
    RUN_TEST(test_safety_and_unknown_default_false);
    return UNITY_END();
}
