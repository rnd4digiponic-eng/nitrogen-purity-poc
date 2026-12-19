#include <unity.h>
#include <cstdint>
#include "control/buzzer_sequencer.h"

void test_canonical_role_patterns() {
    const auto& wifi=buzzerPatternSpec(BuzzerPattern::WifiConnected);
    TEST_ASSERT_EQUAL_UINT8(30,wifi.priority);
    TEST_ASSERT_EQUAL_UINT8(3,wifi.stepCount);
    TEST_ASSERT_EQUAL_UINT16(150,wifi.steps[0].durationMs);
    TEST_ASSERT_TRUE(wifi.steps[0].on);
    TEST_ASSERT_FALSE(wifi.steps[1].on);
    TEST_ASSERT_EQUAL_UINT8(65,buzzerPatternSpec(BuzzerPattern::OtaSuccess).priority);
    TEST_ASSERT_EQUAL_UINT8(2,buzzerPatternSpec(BuzzerPattern::OtaFailed).repeats);
    TEST_ASSERT_EQUAL_UINT16(300,BuzzerSequencer::INTER_PATTERN_GAP_MS);
    TEST_ASSERT_EQUAL_UINT16(50,BuzzerSequencer::PREEMPT_GAP_MS);
}

void test_startup_patterns_play_in_order() {
    BuzzerSequencer sequence;sequence.reset();
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerSequencer::SubmitResult::Started),static_cast<int>(sequence.submit(BuzzerPattern::Boot,0)));
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerSequencer::SubmitResult::Queued),static_cast<int>(sequence.submit(BuzzerPattern::WifiConnected,100)));
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerSequencer::SubmitResult::Queued),static_cast<int>(sequence.submit(BuzzerPattern::MqttConnected,110)));
    sequence.tick(800);TEST_ASSERT_FALSE(sequence.outputOn());
    sequence.tick(1099);TEST_ASSERT_FALSE(sequence.outputOn());
    sequence.tick(1100);TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerPattern::WifiConnected),static_cast<int>(sequence.activePattern()));TEST_ASSERT_TRUE(sequence.outputOn());
    sequence.tick(1250);sequence.tick(1400);sequence.tick(1550);TEST_ASSERT_FALSE(sequence.outputOn());
    sequence.tick(1849);TEST_ASSERT_FALSE(sequence.outputOn());
    sequence.tick(1850);TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerPattern::MqttConnected),static_cast<int>(sequence.activePattern()));TEST_ASSERT_TRUE(sequence.outputOn());
}

void test_trip_preempts_and_replays_critical() {
    BuzzerSequencer sequence;sequence.reset();sequence.submit(BuzzerPattern::CriticalAlarm,0);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerSequencer::SubmitResult::Preempted),static_cast<int>(sequence.submit(BuzzerPattern::OverpressureTrip,100)));
    TEST_ASSERT_FALSE(sequence.outputOn());sequence.tick(150);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerPattern::OverpressureTrip),static_cast<int>(sequence.activePattern()));
    sequence.tick(1150);sequence.tick(1350);sequence.tick(2350);sequence.tick(2550);
    sequence.tick(3550);sequence.tick(3750);sequence.tick(4750);sequence.tick(4950);sequence.tick(5950);sequence.tick(6249);
    TEST_ASSERT_FALSE(sequence.outputOn());sequence.tick(6250);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerPattern::CriticalAlarm),static_cast<int>(sequence.activePattern()));
    TEST_ASSERT_TRUE(sequence.outputOn());
    sequence.reset();sequence.submit(BuzzerPattern::CommandValid,0);sequence.tick(80);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerSequencer::SubmitResult::Queued),static_cast<int>(sequence.submit(BuzzerPattern::CriticalAlarm,100)));
    sequence.tick(129);TEST_ASSERT_FALSE(sequence.outputOn());sequence.tick(130);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerPattern::CriticalAlarm),static_cast<int>(sequence.activePattern()));
    TEST_ASSERT_TRUE(sequence.outputOn());
    sequence.reset();sequence.submit(BuzzerPattern::OtaFailed,0);
    sequence.tick(900);sequence.tick(1100);sequence.tick(1300);sequence.tick(1500);sequence.tick(2400);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerSequencer::SubmitResult::Preempted),static_cast<int>(sequence.submit(BuzzerPattern::CriticalAlarm,2450)));
    sequence.tick(2499);TEST_ASSERT_FALSE(sequence.outputOn());sequence.tick(2500);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerPattern::CriticalAlarm),static_cast<int>(sequence.activePattern()));
    TEST_ASSERT_TRUE(sequence.outputOn());
}

void test_duplicate_events_are_coalesced() {
    BuzzerSequencer sequence;sequence.reset();sequence.submit(BuzzerPattern::Boot,0);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerSequencer::SubmitResult::Coalesced),static_cast<int>(sequence.submit(BuzzerPattern::Boot,1)));
    sequence.submit(BuzzerPattern::WifiConnected,2);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerSequencer::SubmitResult::Coalesced),static_cast<int>(sequence.submit(BuzzerPattern::WifiConnected,3)));
    TEST_ASSERT_EQUAL_UINT8(1,sequence.pendingCount());
}

void test_valid_command_is_debounced_300ms() {
    BuzzerSequencer sequence;sequence.reset();sequence.submit(BuzzerPattern::CommandValid,0);
    sequence.tick(80);sequence.tick(130);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerSequencer::SubmitResult::Debounced),static_cast<int>(sequence.submit(BuzzerPattern::CommandValid,299)));
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerSequencer::SubmitResult::Queued),static_cast<int>(sequence.submit(BuzzerPattern::CommandValid,300)));
    sequence.tick(380);TEST_ASSERT_TRUE(sequence.outputOn());
}

void test_invalid_command_preempts_valid_callback() {
    BuzzerSequencer sequence;sequence.reset();sequence.submit(BuzzerPattern::CommandValid,0);
    sequence.tick(40);TEST_ASSERT_TRUE(sequence.outputOn());
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerSequencer::SubmitResult::Preempted),static_cast<int>(sequence.submit(BuzzerPattern::InvalidCommand,40)));
    TEST_ASSERT_FALSE(sequence.outputOn());sequence.tick(89);TEST_ASSERT_FALSE(sequence.outputOn());
    sequence.tick(90);TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerPattern::InvalidCommand),static_cast<int>(sequence.activePattern()));TEST_ASSERT_TRUE(sequence.outputOn());
}

void test_mute_does_not_mute_overpressure_trip() {
    BuzzerSequencer sequence;sequence.reset();sequence.setEnabled(false,0);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerSequencer::SubmitResult::Muted),static_cast<int>(sequence.submit(BuzzerPattern::MqttConnected,1)));
    TEST_ASSERT_EQUAL_INT(static_cast<int>(BuzzerSequencer::SubmitResult::Started),static_cast<int>(sequence.submit(BuzzerPattern::OverpressureTrip,2)));
    TEST_ASSERT_TRUE(sequence.outputOn());
}

void test_repeat_and_wraparound_boundaries() {
    BuzzerSequencer sequence;sequence.reset();sequence.submit(BuzzerPattern::OtaFailed,0);
    sequence.tick(900);sequence.tick(1100);sequence.tick(1300);sequence.tick(1500);sequence.tick(2400);
    TEST_ASSERT_FALSE(sequence.outputOn());sequence.tick(2699);TEST_ASSERT_FALSE(sequence.outputOn());sequence.tick(2700);TEST_ASSERT_TRUE(sequence.outputOn());
    constexpr uint32_t start=UINT32_MAX-30U;sequence.reset(start);sequence.submit(BuzzerPattern::CommandValid,start);
    sequence.tick(48);TEST_ASSERT_TRUE(sequence.outputOn());sequence.tick(49);TEST_ASSERT_FALSE(sequence.outputOn());
}

int main(){
    UNITY_BEGIN();
    RUN_TEST(test_canonical_role_patterns);
    RUN_TEST(test_startup_patterns_play_in_order);
    RUN_TEST(test_trip_preempts_and_replays_critical);
    RUN_TEST(test_duplicate_events_are_coalesced);
    RUN_TEST(test_valid_command_is_debounced_300ms);
    RUN_TEST(test_invalid_command_preempts_valid_callback);
    RUN_TEST(test_mute_does_not_mute_overpressure_trip);
    RUN_TEST(test_repeat_and_wraparound_boundaries);
    return UNITY_END();
}
