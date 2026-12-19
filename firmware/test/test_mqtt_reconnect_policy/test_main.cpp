#include <unity.h>
#include "network/mqtt_reconnect_policy.h"

void setUp(){}
void tearDown(){}

void test_backoff_sequence_is_bounded_at_sixty_seconds(){
    constexpr uint32_t expected[]={1000U,2000U,4000U,8000U,16000U,32000U,60000U,60000U};
    uint32_t delay=mqtt_reconnect::INITIAL_BACKOFF_MS;
    for(uint32_t value:expected){
        TEST_ASSERT_EQUAL_UINT32(value,delay);
        delay=mqtt_reconnect::nextBackoffMs(delay);
    }
}

void test_active_retry_number_is_one_based_and_saturates(){
    TEST_ASSERT_EQUAL_UINT8(1,mqtt_reconnect::activeRetryNumber(0));
    TEST_ASSERT_EQUAL_UINT8(2,mqtt_reconnect::activeRetryNumber(1));
    TEST_ASSERT_EQUAL_UINT8(255,mqtt_reconnect::activeRetryNumber(254));
    TEST_ASSERT_EQUAL_UINT8(255,mqtt_reconnect::activeRetryNumber(255));
}

void test_jitter_is_bounded_between_zero_and_max_jitter(){
    TEST_ASSERT_EQUAL_UINT32(1000U,mqtt_reconnect::applyJitterMs(1000U,0U));
    TEST_ASSERT_EQUAL_UINT32(1250U,mqtt_reconnect::applyJitterMs(1000U,250U));
    TEST_ASSERT_EQUAL_UINT32(1500U,mqtt_reconnect::applyJitterMs(1000U,500U));
    TEST_ASSERT_EQUAL_UINT32(1000U,mqtt_reconnect::applyJitterMs(1000U,501U));
    TEST_ASSERT_EQUAL_UINT32(60500U,mqtt_reconnect::applyJitterMs(mqtt_reconnect::MAX_BACKOFF_MS,500U));
}

int main(){
    UNITY_BEGIN();
    RUN_TEST(test_backoff_sequence_is_bounded_at_sixty_seconds);
    RUN_TEST(test_active_retry_number_is_one_based_and_saturates);
    RUN_TEST(test_jitter_is_bounded_between_zero_and_max_jitter);
    return UNITY_END();
}
