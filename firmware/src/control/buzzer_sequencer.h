#pragma once

#include <stdint.h>
#include "protocol_types.h"

struct BuzzerStep {
    uint16_t durationMs;
    bool on;
};

struct BuzzerPatternSpec {
    const BuzzerStep* steps;
    uint8_t stepCount;
    uint8_t repeats;
    uint8_t priority;
};

const BuzzerPatternSpec& buzzerPatternSpec(BuzzerPattern pattern);

class BuzzerSequencer {
public:
    enum class SubmitResult : uint8_t {
        Started,
        Queued,
        Preempted,
        Coalesced,
        Debounced,
        Muted,
        QueueFull
    };

    static constexpr uint16_t INTER_PATTERN_GAP_MS = 300;
    static constexpr uint16_t PREEMPT_GAP_MS = 50;
    static constexpr uint16_t COMMAND_VALID_DEBOUNCE_MS = 300;

    void reset(uint32_t nowMs = 0);
    void setEnabled(bool enabled, uint32_t nowMs);
    SubmitResult submit(BuzzerPattern pattern, uint32_t nowMs);
    void tick(uint32_t nowMs);

    bool outputOn() const { return outputOn_; }
    bool active() const { return currentActive_; }
    BuzzerPattern activePattern() const { return current_; }
    uint8_t pendingCount() const { return pendingCount_; }
    bool enabled() const { return enabled_; }

private:
    struct PendingItem {
        BuzzerPattern pattern = BuzzerPattern::CommandValid;
        uint32_t order = 0;
    };

    enum class Phase : uint8_t { Idle, Playing, Gap };
    static constexpr uint8_t MAX_PENDING = 16;

    bool contains(BuzzerPattern pattern) const;
    bool enqueue(BuzzerPattern pattern);
    void removePending(uint8_t index);
    int selectPending() const;
    void start(BuzzerPattern pattern, uint32_t nowMs);
    void enterGap(uint32_t nowMs, uint16_t durationMs);
    void preempt(BuzzerPattern incoming, uint32_t nowMs);
    void removeMutedPending();

    PendingItem pending_[MAX_PENDING]{};
    uint8_t pendingCount_ = 0;
    uint32_t nextOrder_ = 0;
    BuzzerPattern current_ = BuzzerPattern::CommandValid;
    uint8_t stepIndex_ = 0;
    uint8_t repeatIndex_ = 0;
    uint32_t phaseStartedMs_ = 0;
    uint16_t gapDurationMs_ = INTER_PATTERN_GAP_MS;
    uint32_t lastCommandValidMs_ = 0;
    bool commandValidSeen_ = false;
    bool currentActive_ = false;
    bool repeatPending_ = false;
    bool outputOn_ = false;
    bool enabled_ = true;
    Phase phase_ = Phase::Idle;
};
