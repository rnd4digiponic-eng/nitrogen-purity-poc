#include <unity.h>
#include "drivers/lcd_boot_probe.h"

void test_detected_on_first_probe(){
    unsigned probes=0;unsigned waits=0;
    const bool found=lcdboot::detect([&](){++probes;return true;},[&](){++waits;});
    TEST_ASSERT_TRUE(found);
    TEST_ASSERT_EQUAL_UINT(1,probes);
    TEST_ASSERT_EQUAL_UINT(0,waits);
}

void test_detected_on_second_probe(){
    unsigned probes=0;unsigned waits=0;
    const bool found=lcdboot::detect([&](){return ++probes==2;},[&](){++waits;});
    TEST_ASSERT_TRUE(found);
    TEST_ASSERT_EQUAL_UINT(2,probes);
    TEST_ASSERT_EQUAL_UINT(1,waits);
}

void test_absent_after_three_probes(){
    unsigned probes=0;unsigned waits=0;
    const bool found=lcdboot::detect([&](){++probes;return false;},[&](){++waits;});
    TEST_ASSERT_FALSE(found);
    TEST_ASSERT_EQUAL_UINT(3,probes);
    TEST_ASSERT_EQUAL_UINT(2,waits);
}

int main(int,char**){
    UNITY_BEGIN();
    RUN_TEST(test_detected_on_first_probe);
    RUN_TEST(test_detected_on_second_probe);
    RUN_TEST(test_absent_after_three_probes);
    return UNITY_END();
}
