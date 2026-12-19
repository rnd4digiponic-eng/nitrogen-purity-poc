#include "control/buzzer_sequencer.h"
#include <cassert>
#include <cstdint>
#include <iostream>

namespace {
void testCanonicalPatterns() {
    const auto& wifi = buzzerPatternSpec(BuzzerPattern::WifiConnected);
    assert(wifi.priority == 30 && wifi.stepCount == 3 && wifi.repeats == 1);
    assert(wifi.steps[0].on && wifi.steps[0].durationMs == 150);
    assert(!wifi.steps[1].on && wifi.steps[1].durationMs == 150);
    assert(wifi.steps[2].on && wifi.steps[2].durationMs == 150);

    const auto& mqtt = buzzerPatternSpec(BuzzerPattern::MqttConnected);
    assert(mqtt.priority == 35 && mqtt.stepCount == 5);
    assert(mqtt.steps[0].durationMs == 120 && mqtt.steps[4].durationMs == 120);

    const auto& critical = buzzerPatternSpec(BuzzerPattern::CriticalAlarm);
    assert(critical.priority == 100 && critical.stepCount == 7);
    const auto& trip = buzzerPatternSpec(BuzzerPattern::OverpressureTrip);
    assert(trip.priority == 110 && trip.stepCount == 9);
    const auto& ota = buzzerPatternSpec(BuzzerPattern::OtaSuccess);
    assert(ota.priority == 65);
    const auto& failed = buzzerPatternSpec(BuzzerPattern::OtaFailed);
    assert(failed.priority == 90 && failed.repeats == 2);
    assert(BuzzerSequencer::INTER_PATTERN_GAP_MS == 300);
    assert(BuzzerSequencer::PREEMPT_GAP_MS == 50);
}

void testStartupSequenceIsNotMerged() {
    BuzzerSequencer sequence;
    sequence.reset();
    assert(sequence.submit(BuzzerPattern::Boot, 0) == BuzzerSequencer::SubmitResult::Started);
    assert(sequence.submit(BuzzerPattern::WifiConnected, 100) == BuzzerSequencer::SubmitResult::Queued);
    assert(sequence.submit(BuzzerPattern::MqttConnected, 110) == BuzzerSequencer::SubmitResult::Queued);
    assert(sequence.activePattern() == BuzzerPattern::Boot && sequence.outputOn());

    sequence.tick(800);
    assert(!sequence.outputOn());
    sequence.tick(1099);
    assert(!sequence.outputOn());
    sequence.tick(1100);
    assert(sequence.activePattern() == BuzzerPattern::WifiConnected && sequence.outputOn());
    sequence.tick(1250);
    assert(!sequence.outputOn());
    sequence.tick(1400);
    assert(sequence.outputOn());
    sequence.tick(1550);
    assert(!sequence.outputOn());
    sequence.tick(1849);
    assert(!sequence.outputOn());
    sequence.tick(1850);
    assert(sequence.activePattern() == BuzzerPattern::MqttConnected && sequence.outputOn());
}

void testSafetyPreemptionAndImportantReplay() {
    BuzzerSequencer sequence;
    sequence.reset();
    sequence.submit(BuzzerPattern::CriticalAlarm, 0);
    assert(sequence.submit(BuzzerPattern::OverpressureTrip, 100) ==
           BuzzerSequencer::SubmitResult::Preempted);
    assert(!sequence.outputOn() && sequence.pendingCount() == 2);
    sequence.tick(149);
    assert(!sequence.outputOn());
    sequence.tick(150);
    assert(sequence.activePattern() == BuzzerPattern::OverpressureTrip && sequence.outputOn());

    sequence.tick(1150); sequence.tick(1350); sequence.tick(2350); sequence.tick(2550);
    sequence.tick(3550); sequence.tick(3750); sequence.tick(4750); sequence.tick(4950);
    sequence.tick(5950);
    assert(!sequence.outputOn());
    sequence.tick(6249);
    assert(!sequence.outputOn());
    sequence.tick(6250);
    assert(sequence.activePattern() == BuzzerPattern::CriticalAlarm && sequence.outputOn());

    sequence.reset();
    sequence.submit(BuzzerPattern::CommandValid, 0);
    sequence.tick(80);
    assert(sequence.submit(BuzzerPattern::CriticalAlarm, 100) == BuzzerSequencer::SubmitResult::Queued);
    sequence.tick(129);
    assert(!sequence.outputOn());
    sequence.tick(130);
    assert(sequence.activePattern() == BuzzerPattern::CriticalAlarm && sequence.outputOn());

    sequence.reset();
    sequence.submit(BuzzerPattern::OtaFailed, 0);
    sequence.tick(900); sequence.tick(1100); sequence.tick(1300); sequence.tick(1500); sequence.tick(2400);
    assert(sequence.submit(BuzzerPattern::CriticalAlarm, 2450) == BuzzerSequencer::SubmitResult::Preempted);
    sequence.tick(2499);
    assert(!sequence.outputOn());
    sequence.tick(2500);
    assert(sequence.activePattern() == BuzzerPattern::CriticalAlarm && sequence.outputOn());
}

void testCoalescingAndCommandDebounce() {
    BuzzerSequencer sequence;
    sequence.reset();
    sequence.submit(BuzzerPattern::Boot, 0);
    assert(sequence.submit(BuzzerPattern::Boot, 1) == BuzzerSequencer::SubmitResult::Coalesced);
    assert(sequence.submit(BuzzerPattern::WifiConnected, 2) == BuzzerSequencer::SubmitResult::Queued);
    assert(sequence.submit(BuzzerPattern::WifiConnected, 3) == BuzzerSequencer::SubmitResult::Coalesced);
    assert(sequence.pendingCount() == 1);

    sequence.reset();
    sequence.submit(BuzzerPattern::CommandValid, 0);
    sequence.tick(80);
    sequence.tick(130);
    assert(sequence.submit(BuzzerPattern::CommandValid, 299) == BuzzerSequencer::SubmitResult::Debounced);
    assert(sequence.submit(BuzzerPattern::CommandValid, 300) == BuzzerSequencer::SubmitResult::Queued);
    sequence.tick(380);
    assert(sequence.activePattern() == BuzzerPattern::CommandValid && sequence.outputOn());
}

void testCommandValidCanBePreemptedByInvalidCommand() {
    BuzzerSequencer sequence;
    sequence.reset();
    sequence.submit(BuzzerPattern::CommandValid, 0);
    sequence.tick(40);
    assert(sequence.outputOn());
    assert(sequence.submit(BuzzerPattern::InvalidCommand, 40) ==
           BuzzerSequencer::SubmitResult::Preempted);
    assert(!sequence.outputOn());
    sequence.tick(89);
    assert(!sequence.outputOn());
    sequence.tick(90);
    assert(sequence.activePattern() == BuzzerPattern::InvalidCommand);
    assert(sequence.outputOn());
}

void testMuteKeepsTripAudible() {
    BuzzerSequencer sequence;
    sequence.reset();
    sequence.setEnabled(false, 0);
    assert(sequence.submit(BuzzerPattern::MqttConnected, 1) == BuzzerSequencer::SubmitResult::Muted);
    assert(!sequence.outputOn());
    assert(sequence.submit(BuzzerPattern::OverpressureTrip, 2) == BuzzerSequencer::SubmitResult::Started);
    assert(sequence.outputOn());

    sequence.reset();
    sequence.submit(BuzzerPattern::WifiConnected, 0);
    sequence.setEnabled(false, 25);
    assert(!sequence.outputOn());
}

void testRepeatedCycleHasOffBoundary() {
    BuzzerSequencer sequence;
    sequence.reset();
    sequence.submit(BuzzerPattern::OtaFailed, 0);
    sequence.tick(900); sequence.tick(1100); sequence.tick(1300); sequence.tick(1500);
    sequence.tick(2400);
    assert(!sequence.outputOn());
    sequence.tick(2699);
    assert(!sequence.outputOn());
    sequence.tick(2700);
    assert(sequence.outputOn());
}

void testMillisWraparound() {
    BuzzerSequencer sequence;
    constexpr uint32_t start = UINT32_MAX - 30U;
    sequence.reset(start);
    sequence.submit(BuzzerPattern::CommandValid, start);
    sequence.tick(48);
    assert(sequence.outputOn());
    sequence.tick(49);
    assert(!sequence.outputOn());
}
}

int main() {
    testCanonicalPatterns();
    testStartupSequenceIsNotMerged();
    testSafetyPreemptionAndImportantReplay();
    testCoalescingAndCommandDebounce();
    testCommandValidCanBePreemptedByInvalidCommand();
    testMuteKeepsTripAudible();
    testRepeatedCycleHasOffBoundary();
    testMillisWraparound();
    std::cout << "buzzer_sequencer: 8 scenarios passed\n";
    return 0;
}
