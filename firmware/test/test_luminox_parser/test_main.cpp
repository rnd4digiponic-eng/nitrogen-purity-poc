#include <unity.h>
#include <cstring>
#include "drivers/luminox_uart.h"

void test_valid_frame(){SensorSample sample{};const char*frame="O 0203.1 T 029.4 P 0970 % 020.12 e 0000";TEST_ASSERT_EQUAL(static_cast<int>(LuminoxParseStatus::Valid),static_cast<int>(LuminoxUart::parseFrame(frame,strlen(frame),sample,1000)));TEST_ASSERT_FLOAT_WITHIN(0.01F,20.12F,sample.oxygenRawPercent);TEST_ASSERT_FLOAT_WITHIN(0.1F,970.0F,sample.pressureMbar);}
void test_status_error(){SensorSample sample{};const char*frame="O 0203.1 T 029.4 P 0970 % 020.12 e 0001";TEST_ASSERT_EQUAL(static_cast<int>(LuminoxParseStatus::StatusError),static_cast<int>(LuminoxUart::parseFrame(frame,strlen(frame),sample,1000)));}
void test_pressure_range(){SensorSample sample{};const char*frame="O 0203.1 T 029.4 P 1201 % 020.12 e 0000";TEST_ASSERT_EQUAL(static_cast<int>(LuminoxParseStatus::OutOfRange),static_cast<int>(LuminoxUart::parseFrame(frame,strlen(frame),sample,1000)));}
int main(){UNITY_BEGIN();RUN_TEST(test_valid_frame);RUN_TEST(test_status_error);RUN_TEST(test_pressure_range);return UNITY_END();}
