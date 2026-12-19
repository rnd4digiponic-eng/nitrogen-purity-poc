#include <unity.h>
#include <Preferences.h>
#include "storage/runtime_store.h"

void test_measurement_counter_is_persistent_and_idempotent(){host::nvs.clear();host::failNvsWrite=false;RuntimeStore store;TEST_ASSERT_TRUE(store.begin());uint32_t count=99;TEST_ASSERT_TRUE(store.measurementCount(count));TEST_ASSERT_EQUAL_UINT32(0,count);TEST_ASSERT_TRUE(store.recordMeasurement("11111111-1111-4111-8111-111111111111","boot",1000,nullptr,false,99.7F,"stable"));TEST_ASSERT_TRUE(store.measurementCount(count));TEST_ASSERT_EQUAL_UINT32(1,count);TEST_ASSERT_TRUE(store.recordMeasurement("11111111-1111-4111-8111-111111111111","boot",1000,nullptr,false,99.7F,"stable"));TEST_ASSERT_TRUE(store.measurementCount(count));TEST_ASSERT_EQUAL_UINT32(1,count);const auto beforeSecond=host::nvs["runtime/meas_count"];TEST_ASSERT_TRUE(store.recordMeasurement("22222222-2222-4222-8222-222222222222","boot",2000,nullptr,false,99.8F,"stable"));TEST_ASSERT_TRUE(store.measurementCount(count));TEST_ASSERT_EQUAL_UINT32(2,count);host::nvs["runtime/meas_count"]=beforeSecond;RuntimeStore restarted;TEST_ASSERT_TRUE(restarted.begin());TEST_ASSERT_TRUE(restarted.measurementCount(count));TEST_ASSERT_EQUAL_UINT32(2,count);}

int main(){UNITY_BEGIN();RUN_TEST(test_measurement_counter_is_persistent_and_idempotent);return UNITY_END();}
