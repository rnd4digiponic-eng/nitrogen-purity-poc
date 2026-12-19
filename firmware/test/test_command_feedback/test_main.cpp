#include <unity.h>
#include "protocol/command_feedback.h"

namespace {
void test_parse_rejections_use_invalid_pattern(){
    TEST_ASSERT_EQUAL_INT(static_cast<int>(CommandFeedback::Invalid),static_cast<int>(commandFeedbackForParseResult(CommandParseResult::InvalidJson)));
    TEST_ASSERT_EQUAL_INT(static_cast<int>(CommandFeedback::Invalid),static_cast<int>(commandFeedbackForParseResult(CommandParseResult::InvalidCorrelation)));
    TEST_ASSERT_EQUAL_INT(static_cast<int>(CommandFeedback::Invalid),static_cast<int>(commandFeedbackForParseResult(CommandParseResult::SchemaError)));
    TEST_ASSERT_EQUAL_INT(static_cast<int>(CommandFeedback::Invalid),static_cast<int>(commandFeedbackForParseResult(CommandParseResult::UnknownCommand)));
}

void test_time_rejections_use_invalid_pattern(){
    TEST_ASSERT_EQUAL_INT(static_cast<int>(CommandFeedback::Valid),static_cast<int>(commandFeedbackForTimeResult(CommandTimeResult::Allowed)));
    TEST_ASSERT_EQUAL_INT(static_cast<int>(CommandFeedback::Invalid),static_cast<int>(commandFeedbackForTimeResult(CommandTimeResult::TimeNotValid)));
    TEST_ASSERT_EQUAL_INT(static_cast<int>(CommandFeedback::Invalid),static_cast<int>(commandFeedbackForTimeResult(CommandTimeResult::IssuedInFuture)));
    TEST_ASSERT_EQUAL_INT(static_cast<int>(CommandFeedback::Invalid),static_cast<int>(commandFeedbackForTimeResult(CommandTimeResult::Expired)));
    TEST_ASSERT_EQUAL_INT(static_cast<int>(CommandFeedback::Invalid),static_cast<int>(commandFeedbackForTimeResult(CommandTimeResult::InvalidWindow)));
}
}

int main(int,char**){
    UNITY_BEGIN();
    RUN_TEST(test_parse_rejections_use_invalid_pattern);
    RUN_TEST(test_time_rejections_use_invalid_pattern);
    return UNITY_END();
}
