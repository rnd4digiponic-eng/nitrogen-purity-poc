#include <unity.h>
#include "protocol/command_time.h"

namespace {
int64_t epochMs(const char*value){
    int64_t result=0;
    TEST_ASSERT_TRUE(CommandTime::parseUtcMs(value,result));
    return result;
}

void test_parser_rejects_invalid_calendar_and_format(){
    int64_t ignored=0;
    TEST_ASSERT_FALSE(CommandTime::parseUtcMs("2026-02-29T00:00:00.000Z",ignored));
    TEST_ASSERT_TRUE(CommandTime::parseUtcMs("2024-02-29T00:00:00.000Z",ignored));
    TEST_ASSERT_FALSE(CommandTime::parseUtcMs("2026-04-31T00:00:00.000Z",ignored));
    TEST_ASSERT_FALSE(CommandTime::parseUtcMs("2026-09-22T00:00:60.000Z",ignored));
    TEST_ASSERT_FALSE(CommandTime::parseUtcMs("2026-09-22T00:00:00Z",ignored));
}

void test_mutating_command_requires_valid_time(){
    const char*issued="2026-09-22T00:00:00.125Z";
    const char*expires="2026-09-22T00:00:30.125Z";
    const int64_t issuedMs=epochMs(issued);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(CommandTimeResult::Allowed),static_cast<int>(CommandTime::validate(issued,expires,false,true,issuedMs,2000)));
    TEST_ASSERT_EQUAL_INT(static_cast<int>(CommandTimeResult::TimeNotValid),static_cast<int>(CommandTime::validate(issued,expires,false,false,0,2000)));
    TEST_ASSERT_EQUAL_INT(static_cast<int>(CommandTimeResult::IssuedInFuture),static_cast<int>(CommandTime::validate(issued,expires,false,true,issuedMs-2001,2000)));
    TEST_ASSERT_EQUAL_INT(static_cast<int>(CommandTimeResult::Expired),static_cast<int>(CommandTime::validate(issued,expires,false,true,issuedMs+30000,2000)));
}

void test_limited_command_is_allowed_without_wall_clock(){
    const char*issued="2026-09-22T00:00:00.125Z";
    const char*expires="2026-09-22T00:00:30.125Z";
    TEST_ASSERT_EQUAL_INT(static_cast<int>(CommandTimeResult::Allowed),static_cast<int>(CommandTime::validate(issued,expires,true,false,0,2000)));
}
}

int main(int,char**){
    UNITY_BEGIN();
    RUN_TEST(test_parser_rejects_invalid_calendar_and_format);
    RUN_TEST(test_mutating_command_requires_valid_time);
    RUN_TEST(test_limited_command_is_allowed_without_wall_clock);
    return UNITY_END();
}
