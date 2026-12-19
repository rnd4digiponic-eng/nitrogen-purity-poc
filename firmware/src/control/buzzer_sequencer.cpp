#include "control/buzzer_sequencer.h"

namespace {
constexpr BuzzerStep BOOT[] = {{800, true}};
constexpr BuzzerStep WIFI_CONNECTED[] = {{150, true}, {150, false}, {150, true}};
constexpr BuzzerStep MQTT_CONNECTED[] = {
    {120, true}, {120, false}, {120, true}, {120, false}, {120, true}
};
constexpr BuzzerStep WIFI_DISCONNECTED[] = {{700, true}, {200, false}, {150, true}};
constexpr BuzzerStep MQTT_DISCONNECTED[] = {
    {700, true}, {200, false}, {150, true}, {150, false}, {150, true}
};
constexpr BuzzerStep COMMAND_VALID[] = {{80, true}};
constexpr BuzzerStep INVALID_COMMAND[] = {
    {100, true}, {100, false}, {100, true}, {100, false}, {100, true},
    {100, false}, {100, true}, {100, false}, {100, true}
};
constexpr BuzzerStep PRESSURE_WARNING[] = {{250, true}, {250, false}, {250, true}};
constexpr BuzzerStep CRITICAL_ALARM[] = {
    {500, true}, {200, false}, {500, true}, {200, false},
    {500, true}, {200, false}, {500, true}
};
constexpr BuzzerStep OVERPRESSURE_TRIP[] = {
    {1000, true}, {200, false}, {1000, true}, {200, false}, {1000, true},
    {200, false}, {1000, true}, {200, false}, {1000, true}
};
constexpr BuzzerStep MEASUREMENT_DONE[] = {{400, true}, {200, false}, {400, true}};
constexpr BuzzerStep MEASUREMENT_FAILED[] = {
    {600, true}, {200, false}, {600, true}, {200, false}, {600, true}
};
constexpr BuzzerStep CALIBRATION_DONE[] = {{200, true}, {200, false}, {700, true}};
constexpr BuzzerStep OTA_START[] = {
    {100, true}, {100, false}, {100, true}, {100, false}, {800, true}
};
constexpr BuzzerStep OTA_SUCCESS[] = {
    {200, true}, {150, false}, {200, true}, {150, false}, {900, true}
};
constexpr BuzzerStep OTA_FAILED[] = {
    {900, true}, {200, false}, {200, true}, {200, false}, {900, true}
};

constexpr BuzzerPatternSpec SPECS[] = {
    {BOOT, 1, 1, 20},
    {WIFI_CONNECTED, 3, 1, 30},
    {MQTT_CONNECTED, 5, 1, 35},
    {WIFI_DISCONNECTED, 3, 1, 60},
    {MQTT_DISCONNECTED, 5, 1, 55},
    {COMMAND_VALID, 1, 1, 10},
    {INVALID_COMMAND, 9, 1, 70},
    {PRESSURE_WARNING, 3, 1, 75},
    {CRITICAL_ALARM, 7, 1, 100},
    {OVERPRESSURE_TRIP, 9, 1, 110},
    {MEASUREMENT_DONE, 3, 1, 50},
    {MEASUREMENT_FAILED, 5, 1, 80},
    {CALIBRATION_DONE, 3, 1, 50},
    {OTA_START, 5, 1, 45},
    {OTA_SUCCESS, 5, 1, 65},
    {OTA_FAILED, 5, 2, 90}
};

constexpr uint8_t PATTERN_COUNT = sizeof(SPECS) / sizeof(SPECS[0]);

bool isStartupPattern(BuzzerPattern pattern) {
    return pattern == BuzzerPattern::Boot ||
           pattern == BuzzerPattern::WifiConnected ||
           pattern == BuzzerPattern::MqttConnected;
}

bool isUnmutedSafetyPattern(BuzzerPattern pattern) {
    return pattern == BuzzerPattern::OverpressureTrip;
}

bool isImportantPattern(BuzzerPattern pattern) {
    return buzzerPatternSpec(pattern).priority >= 70;
}
}

const BuzzerPatternSpec& buzzerPatternSpec(BuzzerPattern pattern) {
    const uint8_t index = static_cast<uint8_t>(pattern);
    return SPECS[index < PATTERN_COUNT ? index : static_cast<uint8_t>(BuzzerPattern::CommandValid)];
}

void BuzzerSequencer::reset(uint32_t nowMs) {
    pendingCount_ = 0;
    nextOrder_ = 0;
    current_ = BuzzerPattern::CommandValid;
    stepIndex_ = 0;
    repeatIndex_ = 0;
    phaseStartedMs_ = nowMs;
    gapDurationMs_ = INTER_PATTERN_GAP_MS;
    lastCommandValidMs_ = 0;
    commandValidSeen_ = false;
    currentActive_ = false;
    repeatPending_ = false;
    outputOn_ = false;
    enabled_ = true;
    phase_ = Phase::Idle;
}

void BuzzerSequencer::setEnabled(bool enabled, uint32_t nowMs) {
    if (enabled_ == enabled) return;
    enabled_ = enabled;
    if (enabled_) return;

    removeMutedPending();
    if (currentActive_ && !isUnmutedSafetyPattern(current_)) {
        currentActive_ = false;
        repeatPending_ = false;
        enterGap(nowMs, PREEMPT_GAP_MS);
    }
}

BuzzerSequencer::SubmitResult BuzzerSequencer::submit(BuzzerPattern pattern, uint32_t nowMs) {
    if (!enabled_ && !isUnmutedSafetyPattern(pattern)) return SubmitResult::Muted;

    if (pattern == BuzzerPattern::CommandValid) {
        if (commandValidSeen_ &&
            static_cast<uint32_t>(nowMs - lastCommandValidMs_) < COMMAND_VALID_DEBOUNCE_MS) {
            return SubmitResult::Debounced;
        }
        commandValidSeen_ = true;
        lastCommandValidMs_ = nowMs;
    }

    if (contains(pattern)) return SubmitResult::Coalesced;

    if (phase_ == Phase::Idle && pendingCount_ == 0) {
        start(pattern, nowMs);
        return SubmitResult::Started;
    }

    if (phase_ == Phase::Playing && currentActive_) {
        const uint8_t incomingPriority = buzzerPatternSpec(pattern).priority;
        const uint8_t currentPriority = buzzerPatternSpec(current_).priority;
        const bool preserveStartupOrder = isStartupPattern(current_) && isStartupPattern(pattern);
        if (!preserveStartupOrder && incomingPriority > currentPriority) {
            preempt(pattern, nowMs);
            return SubmitResult::Preempted;
        }
    }

    if (phase_ == Phase::Gap && repeatPending_ && currentActive_ &&
        buzzerPatternSpec(pattern).priority > buzzerPatternSpec(current_).priority) {
        preempt(pattern, nowMs);
        return SubmitResult::Preempted;
    }

    if (!enqueue(pattern)) return SubmitResult::QueueFull;

    // A completed operational pattern normally owns a 300 ms audible guard.
    // Critical/trip arriving inside that guard may use the LOW time already
    // elapsed and start as soon as the 50 ms safety transition is satisfied.
    if (phase_ == Phase::Gap && !currentActive_ &&
        buzzerPatternSpec(pattern).priority >= buzzerPatternSpec(BuzzerPattern::CriticalAlarm).priority &&
        gapDurationMs_ > PREEMPT_GAP_MS) {
        gapDurationMs_ = PREEMPT_GAP_MS;
    }
    return SubmitResult::Queued;
}

void BuzzerSequencer::tick(uint32_t nowMs) {
    if (phase_ == Phase::Playing && currentActive_) {
        const BuzzerPatternSpec& spec = buzzerPatternSpec(current_);
        if (static_cast<uint32_t>(nowMs - phaseStartedMs_) < spec.steps[stepIndex_].durationMs) return;

        ++stepIndex_;
        if (stepIndex_ < spec.stepCount) {
            phaseStartedMs_ = nowMs;
            outputOn_ = spec.steps[stepIndex_].on;
            return;
        }

        outputOn_ = false;
        if (static_cast<uint8_t>(repeatIndex_ + 1U) < spec.repeats) {
            ++repeatIndex_;
            repeatPending_ = true;
            phase_ = Phase::Gap;
            phaseStartedMs_ = nowMs;
            gapDurationMs_ = INTER_PATTERN_GAP_MS;
            return;
        }

        currentActive_ = false;
        repeatPending_ = false;
        phase_ = Phase::Gap;
        phaseStartedMs_ = nowMs;
        gapDurationMs_ = INTER_PATTERN_GAP_MS;
        return;
    }

    if (phase_ != Phase::Gap ||
        static_cast<uint32_t>(nowMs - phaseStartedMs_) < gapDurationMs_) return;

    if (repeatPending_ && currentActive_) {
        repeatPending_ = false;
        stepIndex_ = 0;
        phase_ = Phase::Playing;
        phaseStartedMs_ = nowMs;
        outputOn_ = buzzerPatternSpec(current_).steps[0].on;
        return;
    }

    const int next = selectPending();
    if (next < 0) {
        phase_ = Phase::Idle;
        outputOn_ = false;
        return;
    }

    const BuzzerPattern pattern = pending_[next].pattern;
    removePending(static_cast<uint8_t>(next));
    start(pattern, nowMs);
}

bool BuzzerSequencer::contains(BuzzerPattern pattern) const {
    if (currentActive_ && current_ == pattern) return true;
    for (uint8_t i = 0; i < pendingCount_; ++i) {
        if (pending_[i].pattern == pattern) return true;
    }
    return false;
}

bool BuzzerSequencer::enqueue(BuzzerPattern pattern) {
    if (pendingCount_ < MAX_PENDING) {
        pending_[pendingCount_++] = PendingItem{pattern, nextOrder_++};
        return true;
    }

    uint8_t lowest = 0;
    for (uint8_t i = 1; i < pendingCount_; ++i) {
        const uint8_t candidatePriority = buzzerPatternSpec(pending_[i].pattern).priority;
        const uint8_t lowestPriority = buzzerPatternSpec(pending_[lowest].pattern).priority;
        if (candidatePriority < lowestPriority ||
            (candidatePriority == lowestPriority && pending_[i].order > pending_[lowest].order)) {
            lowest = i;
        }
    }

    if (buzzerPatternSpec(pattern).priority <= buzzerPatternSpec(pending_[lowest].pattern).priority) return false;
    removePending(lowest);
    pending_[pendingCount_++] = PendingItem{pattern, nextOrder_++};
    return true;
}

void BuzzerSequencer::removePending(uint8_t index) {
    if (index >= pendingCount_) return;
    for (uint8_t i = index; static_cast<uint8_t>(i + 1U) < pendingCount_; ++i) {
        pending_[i] = pending_[i + 1U];
    }
    --pendingCount_;
}

int BuzzerSequencer::selectPending() const {
    if (pendingCount_ == 0) return -1;

    bool hasUrgent = false;
    for (uint8_t i = 0; i < pendingCount_; ++i) {
        if (buzzerPatternSpec(pending_[i].pattern).priority >= 55) {
            hasUrgent = true;
            break;
        }
    }

    int selected = -1;
    if (!hasUrgent) {
        for (uint8_t i = 0; i < pendingCount_; ++i) {
            if (!isStartupPattern(pending_[i].pattern)) continue;
            if (selected < 0 || pending_[i].order < pending_[selected].order) selected = i;
        }
        if (selected >= 0) return selected;
    }

    for (uint8_t i = 0; i < pendingCount_; ++i) {
        if (hasUrgent && buzzerPatternSpec(pending_[i].pattern).priority < 55) continue;
        if (selected < 0) {
            selected = i;
            continue;
        }
        const uint8_t candidatePriority = buzzerPatternSpec(pending_[i].pattern).priority;
        const uint8_t selectedPriority = buzzerPatternSpec(pending_[selected].pattern).priority;
        if (candidatePriority > selectedPriority ||
            (candidatePriority == selectedPriority && pending_[i].order < pending_[selected].order)) {
            selected = i;
        }
    }
    return selected;
}

void BuzzerSequencer::start(BuzzerPattern pattern, uint32_t nowMs) {
    current_ = pattern;
    currentActive_ = true;
    repeatPending_ = false;
    stepIndex_ = 0;
    repeatIndex_ = 0;
    phase_ = Phase::Playing;
    phaseStartedMs_ = nowMs;
    outputOn_ = buzzerPatternSpec(pattern).steps[0].on;
}

void BuzzerSequencer::enterGap(uint32_t nowMs, uint16_t durationMs) {
    outputOn_ = false;
    phase_ = Phase::Gap;
    phaseStartedMs_ = nowMs;
    gapDurationMs_ = durationMs;
}

void BuzzerSequencer::preempt(BuzzerPattern incoming, uint32_t nowMs) {
    if (isImportantPattern(current_)) enqueue(current_);
    currentActive_ = false;
    repeatPending_ = false;
    enqueue(incoming);
    enterGap(nowMs, PREEMPT_GAP_MS);
}

void BuzzerSequencer::removeMutedPending() {
    uint8_t index = 0;
    while (index < pendingCount_) {
        if (isUnmutedSafetyPattern(pending_[index].pattern)) {
            ++index;
        } else {
            removePending(index);
        }
    }
}
