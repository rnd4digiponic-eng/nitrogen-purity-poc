#include "control/stability_window.h"
#include <cmath>
#include <cfloat>

void StabilityWindow::configure(const StabilityConfig& config) {
    config_ = config;
    if (config_.window_samples < 5) config_.window_samples = 5;
    if (config_.window_samples > MAX_SAMPLES) config_.window_samples = MAX_SAMPLES;
    reset();
}

void StabilityWindow::reset() {
    count_ = 0; head_ = 0; criteriaActive_ = false; criteriaStartedMs_ = 0; last_ = {};
}

StabilityMetrics StabilityWindow::add(float value, uint32_t uptimeMs) {
    points_[head_] = {value, uptimeMs};
    head_ = static_cast<uint8_t>((head_ + 1U) % config_.window_samples);
    if (count_ < config_.window_samples) ++count_;
    last_ = metrics();
    const bool criteria = last_.full && last_.range <= config_.max_range_percent &&
        last_.stddev <= config_.max_stddev_percent &&
        std::fabs(last_.slopePerSecond) <= config_.max_abs_slope_percent_per_s;
    if (!criteria) {
        criteriaActive_ = false;
        criteriaStartedMs_ = 0;
    } else if (!criteriaActive_) {
        criteriaActive_ = true;
        criteriaStartedMs_ = uptimeMs;
    }
    last_.stable = criteriaActive_ && static_cast<uint32_t>(uptimeMs - criteriaStartedMs_) >= config_.min_stable_duration_ms;
    return last_;
}

StabilityMetrics StabilityWindow::metrics() const {
    StabilityMetrics result{};
    result.sampleCount = count_;
    result.full = count_ == config_.window_samples;
    if (count_ == 0) return result;
    float minValue = FLT_MAX, maxValue = -FLT_MAX;
    double sum = 0.0;
    double meanX = 0.0;
    const uint8_t oldest = count_ == config_.window_samples ? head_ : 0;
    const uint32_t origin = points_[oldest].uptimeMs;
    for (uint8_t i=0;i<count_;++i) {
        const Point& p = points_[(oldest+i)%config_.window_samples];
        minValue = p.value < minValue ? p.value : minValue;
        maxValue = p.value > maxValue ? p.value : maxValue;
        sum += p.value;
        meanX += static_cast<double>(static_cast<uint32_t>(p.uptimeMs-origin))/1000.0;
    }
    const double mean = sum / count_;
    meanX /= count_;
    double variance = 0.0, numerator = 0.0, denominator = 0.0;
    for (uint8_t i=0;i<count_;++i) {
        const Point& p = points_[(oldest+i)%config_.window_samples];
        const double x = static_cast<double>(static_cast<uint32_t>(p.uptimeMs-origin))/1000.0;
        const double dy = p.value-mean;
        variance += dy*dy;
        numerator += (x-meanX)*dy;
        denominator += (x-meanX)*(x-meanX);
    }
    result.mean = static_cast<float>(mean);
    result.range = maxValue-minValue;
    result.stddev = static_cast<float>(std::sqrt(variance/count_));
    result.slopePerSecond = denominator > 0.0 ? static_cast<float>(numerator/denominator) : 0.0F;
    return result;
}
