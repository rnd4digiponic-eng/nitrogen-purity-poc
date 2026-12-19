#include "ui/lcd_renderer.h"

#include <cassert>
#include <cstring>
#include <iostream>

namespace {
LcdViewModel baseView(){
    LcdViewModel view{};view.state=MachineState::Idle;view.nowMs=10000;view.uptimeMs=10000;
    view.wifiConnected=true;view.mqttConnected=true;view.rssiDbm=-58;
    std::strcpy(view.wifiSlot,"primary");std::strcpy(view.ipAddress,"192.168.1.70");
    std::strcpy(view.firmwareVersion,"1.0.0");std::strcpy(view.hardwareId,"a1b2c3d4e5f6");
    view.sensor.valid=true;view.sensor.capturedUptimeMs=9600;
    view.sensor.oxygenCalibratedPercent=20.95F;view.sensor.oxygenRawPercent=20.95F;
    view.sensor.pressureMbar=970.0F;view.sensor.temperatureCelsius=25.5F;
    return view;
}

void exactWidth(const LcdFrame&frame){for(const auto&line:frame.lines)assert(std::strlen(line)==20);}

void testExactWidthAndOverflow(){
    AppConfig config{};auto view=baseView();view.wifiConnected=false;view.wifiConnecting=true;
    std::strcpy(view.wifiSlot,"primary");std::strcpy(view.wifiSsid,"Nitromax-Office-SSID-Long");
    LcdFrame frame{};LcdRenderer::render(view,config,0,frame);exactWidth(frame);
    assert(LcdRenderer::screen(view)==LcdScreen::WifiConnecting);
    assert(frame.lines[2][19]=='>');
}

void testStaleUsesUnavailableMarker(){
    AppConfig config{};auto view=baseView();view.nowMs=13000;
    LcdFrame frame{};LcdRenderer::render(view,config,0,frame);
    assert(std::strstr(frame.lines[1],"O2:--.--%")!=nullptr);
    assert(std::strstr(frame.lines[2],"Sensor:STALE")!=nullptr);
}

void testMeasurementSurvivesNetworkLossAndUsesMean(){
    AppConfig config{};auto view=baseView();view.state=MachineState::MeasurementSampling;
    view.wifiConnected=false;view.mqttConnected=false;view.operation.type=OperationType::Measurement;
    view.operation.startedUptimeMs=1000;view.operation.timeoutMs=120000;
    view.sensor.oxygenCalibratedPercent=20.95F;view.measurementMean=view.sensor;
    view.measurementMean.oxygenCalibratedPercent=0.28F;view.measurementSampleCount=7;
    view.measurementStability.sampleCount=7;view.measurementStability.range=0.018F;
    LcdFrame frame{};LcdRenderer::render(view,config,0,frame);
    assert(LcdRenderer::screen(view)==LcdScreen::Measurement);
    assert(std::strstr(frame.lines[0],"MEASURING")!=nullptr);
    assert(std::strstr(frame.lines[0],"W- M-")!=nullptr);
    assert(std::strstr(frame.lines[1],"00.28")!=nullptr);
}

void testSafetyPriorityAndValveTruth(){
    AppConfig config{};auto view=baseView();view.state=MachineState::MeasurementSampling;
    view.pressureWarningActive=true;view.pressureFaultLatched=true;view.sensorFaultLatched=true;
    view.solenoidOpen=true;view.sensor.pressureMbar=1156.0F;
    LcdFrame frame{};LcdRenderer::render(view,config,0,frame);
    assert(LcdRenderer::screen(view)==LcdScreen::PressureTrip);
    assert(std::strstr(frame.lines[0],"OVERPRESS")!=nullptr);
    assert(std::strstr(frame.lines[2],"!UNSAFE!")!=nullptr);
}

void testWarningPreemptsMeasurement(){
    AppConfig config{};auto view=baseView();view.state=MachineState::MeasurementSampling;
    view.pressureWarningActive=true;view.solenoidOpen=true;view.sensor.pressureMbar=1110.0F;
    LcdFrame frame{};LcdRenderer::render(view,config,0,frame);
    assert(LcdRenderer::screen(view)==LcdScreen::PressureWarning);
    assert(std::strstr(frame.lines[0],"PRESS WARN")!=nullptr);
    assert(std::strstr(frame.lines[2],"Valve:O")!=nullptr);
}

void testConnectionIndicators(){
    AppConfig config{};auto view=baseView();view.wifiConnected=false;view.wifiConnecting=true;view.mqttConnected=false;
    view.wifiAttempt=1;view.wifiRetryMs=12000;
    LcdFrame frame{};LcdRenderer::render(view,config,0,frame);
    assert(std::strstr(frame.lines[0],"W~ M-")!=nullptr);
    assert(std::strstr(frame.lines[3],"Try:1 Remain:12s")!=nullptr);
    view.wifiConnected=true;view.wifiConnecting=false;view.mqttConnecting=true;
    view.mqttAttempt=2;view.mqttRetryMs=2000;
    LcdRenderer::render(view,config,0,frame);
    assert(LcdRenderer::screen(view)==LcdScreen::MqttConnecting);
    assert(std::strstr(frame.lines[0],"W+ M~")!=nullptr);
    assert(std::strstr(frame.lines[3],"Retry:2 Remain:02s")!=nullptr);
    view.mqttConnecting=false;
    LcdRenderer::render(view,config,0,frame);
    assert(LcdRenderer::screen(view)==LcdScreen::Idle);
    assert(std::strstr(frame.lines[0],"W+ M-")!=nullptr);
}

void testFiveSecondCompletionNotice(){
    AppConfig config{};auto view=baseView();view.notice.type=DisplayNoticeType::MeasurementDone;
    view.notice.startedUptimeMs=9000;view.notice.durationMs=5000;view.notice.sample=view.sensor;
    view.notice.operationDurationMs=42000;view.notice.sampleCount=38;
    LcdFrame frame{};LcdRenderer::render(view,config,0,frame);
    assert(LcdRenderer::screen(view)==LcdScreen::Notice);
    assert(std::strstr(frame.lines[0],"MEASURE DONE")!=nullptr);
    view.nowMs=14000;LcdRenderer::render(view,config,0,frame);
    assert(LcdRenderer::screen(view)==LcdScreen::Idle);
}

void testOtaAndCarouselBoundaries(){
    AppConfig config{};auto view=baseView();view.ota.phase=OtaDisplayPhase::Downloading;
    view.ota.percent=50;view.ota.downloadedBytes=544768;view.ota.totalBytes=1089536;
    LcdFrame frame{};LcdRenderer::render(view,config,0,frame);
    assert(std::strstr(frame.lines[0],"OTA DOWNLOAD")!=nullptr);
    assert(std::strstr(frame.lines[1],"050%")!=nullptr);
    view.ota={};view.uptimeMs=100ULL*86400000ULL+3723000ULL;
    LcdRenderer::render(view,config,1,frame);
    assert(std::strstr(frame.lines[3],"Up:99d+")!=nullptr);
    view.completedMeasurementCountValid=true;view.completedMeasurementCount=123;
    LcdRenderer::render(view,config,2,frame);
    assert(std::strstr(frame.lines[3],"Count:000123")!=nullptr);
}

void testBootPrecheckFinalAndGenericErrorLayouts(){
    AppConfig config{};auto view=baseView();LcdFrame frame{};
    view.state=MachineState::Booting;LcdRenderer::render(view,config,0,frame);
    assert(std::strstr(frame.lines[0],"BOOTING")!=nullptr&&std::strstr(frame.lines[1],"FW:1.0.0")!=nullptr);
    view.state=MachineState::MeasurementPrecheck;view.operation.timeoutMs=120000;
    LcdRenderer::render(view,config,3,frame);assert(std::strstr(frame.lines[0],"MEAS PRECHK")!=nullptr&&std::strstr(frame.lines[3],"INTERLOCK")!=nullptr);
    view.state=MachineState::MeasurementFinalizing;view.measurementMean=view.sensor;view.solenoidOpen=false;
    LcdRenderer::render(view,config,2,frame);assert(std::strstr(frame.lines[0],"MEAS FINAL")!=nullptr&&std::strstr(frame.lines[1],"Valve:C")!=nullptr);
    view.state=MachineState::Error;view.storageFaultLatched=true;
    LcdRenderer::render(view,config,0,frame);assert(std::strstr(frame.lines[1],"STORAGE FAULT")!=nullptr);
}

void testCalibrationStreamAndOtaPhaseLayouts(){
    AppConfig config{};auto view=baseView();LcdFrame frame{};
    view.state=MachineState::CalibrationSampling;view.operation.type=OperationType::CalibrationAuto;
    view.operation.timeoutMs=120000;view.calibrationStability.sampleCount=10;
    LcdRenderer::render(view,config,0,frame);assert(std::strstr(frame.lines[0],"CAL AUTO")!=nullptr&&std::strstr(frame.lines[1],"Raw O2")!=nullptr);
    view.state=MachineState::Idle;view.operation.type=OperationType::Stream;view.operation.maxSamples=30;
    view.operation.sentSamples=18;view.operation.startedUptimeMs=0;view.operation.timeoutMs=30000;view.operation.intervalMs=1000;
    LcdRenderer::render(view,config,0,frame);assert(std::strstr(frame.lines[0],"IDLE+STREAM")!=nullptr&&std::strstr(frame.lines[2],"018/030")!=nullptr);
    view.operation={};view.ota.phase=OtaDisplayPhase::Precheck;std::strcpy(view.ota.previousVersion,"1.0.0");std::strcpy(view.ota.targetVersion,"1.1.0");
    LcdRenderer::render(view,config,0,frame);assert(std::strstr(frame.lines[0],"OTA PRECHECK")!=nullptr);
    view.ota.phase=OtaDisplayPhase::Verifying;LcdRenderer::render(view,config,0,frame);assert(std::strstr(frame.lines[0],"OTA VERIFY")!=nullptr);
    view.ota.phase=OtaDisplayPhase::Restarting;view.ota.rebootDelayMs=3000;view.ota.phaseStartedUptimeMs=view.nowMs;
    LcdRenderer::render(view,config,0,frame);assert(std::strstr(frame.lines[0],"RESTARTING")!=nullptr);
}
}

int main(){
    testExactWidthAndOverflow();testStaleUsesUnavailableMarker();
    testMeasurementSurvivesNetworkLossAndUsesMean();testSafetyPriorityAndValveTruth();
    testWarningPreemptsMeasurement();testConnectionIndicators();
    testFiveSecondCompletionNotice();testOtaAndCarouselBoundaries();
    testBootPrecheckFinalAndGenericErrorLayouts();testCalibrationStreamAndOtaPhaseLayouts();
    std::cout<<"lcd_renderer: 10 scenarios passed\n";
    return 0;
}
