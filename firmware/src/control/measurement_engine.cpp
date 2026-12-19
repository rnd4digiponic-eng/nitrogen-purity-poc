#include "control/measurement_engine.h"
#include "control/sample_event_cadence.h"
#include <cstring>

void MeasurementEngine::configure(const AppConfig& config) {
    config_=config; window_.configure(config.stability);
    windowCapacity_=config.stability.window_samples;
    if(windowCapacity_<5)windowCapacity_=5;
    if(windowCapacity_>StabilityWindow::MAX_SAMPLES)windowCapacity_=StabilityWindow::MAX_SAMPLES;
}

void MeasurementEngine::start(const ControlCommand& command,uint32_t nowMs) {
    reset();
    operation_.type=OperationType::Measurement;
    std::strncpy(operation_.messageId,command.messageId,sizeof(operation_.messageId)-1);
    std::strncpy(operation_.name,command.name,sizeof(operation_.name)-1);
    operation_.startedUptimeMs=nowMs;
    operation_.lastEmitUptimeMs=nowMs;
    operation_.timeoutMs=command.timeoutMs;
    operation_.intervalMs=command.intervalMs;
    operation_.emitSamples=command.emitSamples;
    operation_.commandHash=command.commandHash;
}

void MeasurementEngine::reset() {
    operation_={}; lastSample_={}; metrics_={}; sampleCount_=0; window_.reset();
    windowHead_=0;windowCount_=0;
}

StabilityMetrics MeasurementEngine::addSample(const SensorSample& sample,uint32_t nowMs) {
    lastSample_=sample;
    samples_[windowHead_]=sample;
    windowHead_=static_cast<uint8_t>((windowHead_+1U)%windowCapacity_);
    if(windowCount_<windowCapacity_)++windowCount_;
    if (sampleCount_<65535) ++sampleCount_;
    metrics_=window_.add(sample.oxygenCalibratedPercent,nowMs);
    return metrics_;
}

bool MeasurementEngine::timedOut(uint32_t nowMs) const {
    return operation_.type==OperationType::Measurement && static_cast<uint32_t>(nowMs-operation_.startedUptimeMs)>=operation_.timeoutMs;
}

bool MeasurementEngine::shouldEmit(uint32_t nowMs) const {
    return operation_.emitSamples && SampleEventCadence::due(nowMs,operation_.intervalMs,operation_.lastEmitUptimeMs);
}

void MeasurementEngine::markEmitted(uint32_t nowMs) {
    SampleEventCadence::consumeDue(nowMs,operation_.intervalMs,operation_.lastEmitUptimeMs);
}

float MeasurementEngine::nitrogenPercent() const {
    return 100.0F-windowMeanSample().oxygenCalibratedPercent-config_.measurement.other_gases_percent;
}

SensorSample MeasurementEngine::windowMeanSample() const {
    SensorSample mean=lastSample_;
    if(windowCount_==0)return mean;
    double raw=0,calibrated=0,partial=0,pressure=0,temperature=0;
    for(uint8_t i=0;i<windowCount_;++i){
        raw+=samples_[i].oxygenRawPercent;
        calibrated+=samples_[i].oxygenCalibratedPercent;
        partial+=samples_[i].ppO2Mbar;
        pressure+=samples_[i].pressureMbar;
        temperature+=samples_[i].temperatureCelsius;
    }
    mean.oxygenRawPercent=static_cast<float>(raw/windowCount_);
    mean.oxygenCalibratedPercent=static_cast<float>(calibrated/windowCount_);
    mean.ppO2Mbar=static_cast<float>(partial/windowCount_);
    mean.pressureMbar=static_cast<float>(pressure/windowCount_);
    mean.temperatureCelsius=static_cast<float>(temperature/windowCount_);
    return mean;
}
