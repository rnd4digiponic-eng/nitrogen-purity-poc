#include <unity.h>
#include "control/sample_event_cadence.h"

namespace {
void test_jitter_does_not_shift_deadline(){
    uint32_t anchor=0;
    TEST_ASSERT_FALSE(SampleEventCadence::consumeDue(999,1000,anchor));
    TEST_ASSERT_TRUE(SampleEventCadence::consumeDue(1005,1000,anchor));
    TEST_ASSERT_EQUAL_UINT32(1000,anchor);
    TEST_ASSERT_FALSE(SampleEventCadence::consumeDue(1998,1000,anchor));
    TEST_ASSERT_TRUE(SampleEventCadence::consumeDue(2003,1000,anchor));
    TEST_ASSERT_EQUAL_UINT32(2000,anchor);
}

void test_missed_intervals_are_not_replayed(){
    uint32_t anchor=1000;
    TEST_ASSERT_TRUE(SampleEventCadence::consumeDue(4600,1000,anchor));
    TEST_ASSERT_EQUAL_UINT32(4000,anchor);
    TEST_ASSERT_FALSE(SampleEventCadence::consumeDue(4600,1000,anchor));
}

void test_millis_wraparound(){
    uint32_t anchor=0xFFFFFF00U;
    TEST_ASSERT_FALSE(SampleEventCadence::consumeDue(0x00000200U,1000,anchor));
    TEST_ASSERT_TRUE(SampleEventCadence::consumeDue(0x00000320U,1000,anchor));
    TEST_ASSERT_EQUAL_HEX32(0x000002E8U,anchor);
    TEST_ASSERT_FALSE(SampleEventCadence::consumeDue(0x00000320U,1000,anchor));
}
}

int main(int,char**){
    UNITY_BEGIN();
    RUN_TEST(test_jitter_does_not_shift_deadline);
    RUN_TEST(test_missed_intervals_are_not_replayed);
    RUN_TEST(test_millis_wraparound);
    return UNITY_END();
}
