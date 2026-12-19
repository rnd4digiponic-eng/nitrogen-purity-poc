#include "control/measurement_engine.h"
#include <cassert>
#include <cmath>
#include <iostream>

int main(){
    MeasurementEngine engine;
    AppConfig config{};config.stability.window_samples=5;config.measurement.other_gases_percent=0.25F;
    engine.configure(config);
    ControlCommand command{};command.timeoutMs=5000;command.intervalMs=1000;command.emitSamples=true;
    const uint32_t started=0xfffffff0U;
    engine.start(command,started);
    assert(!engine.shouldEmit(started+999U));
    assert(engine.shouldEmit(started+1005U));
    engine.markEmitted(started+1005U);
    assert(!engine.shouldEmit(started+1998U));
    assert(engine.shouldEmit(started+2003U));
    for(uint32_t i=0;i<6;++i){
        SensorSample sample{};sample.valid=true;sample.oxygenRawPercent=i;
        sample.oxygenCalibratedPercent=i*1.1F;sample.pressureMbar=1000+i;
        sample.ppO2Mbar=10+i;sample.temperatureCelsius=20+i;
        engine.addSample(sample,i*1000);
    }
    const auto mean=engine.windowMeanSample();
    assert(std::fabs(mean.oxygenRawPercent-3.0F)<0.0001F);
    assert(std::fabs(mean.oxygenCalibratedPercent-3.3F)<0.0001F);
    assert(std::fabs(mean.pressureMbar-1003.0F)<0.0001F);
    assert(std::fabs(mean.ppO2Mbar-13.0F)<0.0001F);
    assert(std::fabs(mean.temperatureCelsius-23.0F)<0.0001F);
    assert(std::fabs(engine.nitrogenPercent()-96.45F)<0.0001F);
    assert(engine.sampleCount()==6);
    assert(!engine.timedOut(0xfffffff0U+4999U));
    assert(engine.timedOut(0xfffffff0U+5000U));
    engine.reset();assert(engine.sampleCount()==0);
    assert(engine.windowMeanSample().oxygenRawPercent==0);
    std::cout<<"measurement_mean: 15 assertions passed\n";
}
