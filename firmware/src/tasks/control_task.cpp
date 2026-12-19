#include "tasks/control_task.h"
#include "app/app_context.h"
#include "task_config.h"
#include "control/machine_fsm.h"
#include "control/measurement_engine.h"
#include "control/sample_event_cadence.h"
#include "control/pressure_safety.h"
#include "control/stability_window.h"
#include "control/calibration_engine.h"
#include "error_codes.h"
#include <Arduino.h>
#include <atomic>
#include <cstring>
#include <cmath>

namespace {
MachineFsm fsm;
MeasurementEngine measurement;
PressureSafety pressure;
StabilityWindow calibrationWindow;
StabilityMetrics calibrationMetrics{};
float calibrationIdleHours=0.0F;
ActiveOperation active{};
SensorSample latest{};
RuntimeRecord runtime{};
bool measurementPrecheckPending=false;
bool measurementFlowStarted=false;
bool terminalPending=false;
char pendingTerminalIds[2][37]{};
uint8_t pendingTerminalCount=0;
uint32_t lastTripBuzzerMs=0;
uint32_t lastCriticalBuzzerMs=0;
uint32_t lastWarningBuzzerMs=0;
bool tripBuzzerStarted=false;
bool criticalBuzzerStarted=false;
uint32_t lastValidSensorMs=0;
uint32_t sensorLostStartedMs=0;
uint16_t consecutiveSensorErrors=0;
bool sensorLost=false;
bool sensorFaultLatched=false;
uint8_t invalidFlowRecoverySamples=0;
AppConfig controlConfig{};
uint32_t appliedConfigGeneration=0;
std::atomic<uint32_t> minimumFreeStackBytes{0};

void refreshConfig(){
    const uint32_t generation=app.configGeneration();
    if(generation==appliedConfigGeneration)return;
    AppConfig candidate{};
    if(!app.copyConfig(candidate))return;
    controlConfig=candidate;
    pressure.configure(controlConfig.pressure);
    measurement.configure(controlConfig);
    calibrationWindow.configure(controlConfig.stability);
    appliedConfigGeneration=generation;
}

void pushResult(const ControlResult& result){xQueueSend(app.controlResultQueue,&result,pdMS_TO_TICKS(20));}
void pushRequiredResult(const ControlResult& result){xQueueSend(app.controlResultQueue,&result,portMAX_DELAY);}
void buzzer(BuzzerPattern pattern,uint8_t priority){BuzzerRequest request{pattern,priority};xQueueSend(app.buzzerQueue,&request,0);}
void updateSnapshot(){
    RuntimeSnapshot snapshot{};app.copySnapshot(snapshot);
    snapshot.state=fsm.state();snapshot.operation=active;snapshot.sensor=latest;
    snapshot.measurementMean=measurement.windowMeanSample();
    snapshot.measurementStability=measurement.stability();
    snapshot.measurementSampleCount=measurement.sampleCount();
    snapshot.calibrationStability=calibrationMetrics;
    snapshot.calibrationIdleHours=calibrationIdleHours;
    snapshot.solenoidOpen=app.solenoid.isOpen();snapshot.pressureFaultLatched=pressure.tripLatched();
    snapshot.pressureWarningActive=pressure.warningActive();
    snapshot.pressureResetEligible=pressure.resetEligible();
    snapshot.pressureSafeDurationMs=pressure.safeDurationMs(millis());
    snapshot.sensorFaultLatched=sensorFaultLatched;
    std::strncpy(snapshot.pressureFaultCode,runtime.pressureFaultCode,sizeof(snapshot.pressureFaultCode)-1);
    app.updateControlSnapshot(snapshot);
}
void stateChanged(MachineState from,MachineState to,const char*reason,const char*commandId){ControlResult r{};r.type=ControlResultType::StateChanged;r.fromState=from;r.toState=to;std::strncpy(r.reason,reason,sizeof(r.reason)-1);if(commandId)std::strncpy(r.messageId,commandId,sizeof(r.messageId)-1);pushResult(r);updateSnapshot();}
bool transition(MachineState to,const char*reason,const char*id){const auto from=fsm.state();if(!fsm.transition(to))return false;stateChanged(from,to,reason,id);return true;}
bool persistActive(PendingPhase phase){app.runtimeStore.load(runtime);runtime.operation=active;runtime.phase=phase;std::strncpy(runtime.previousBootId,app.bootId,sizeof(runtime.previousBootId)-1);return app.runtimeStore.saveOperation(runtime);}
void accepted(const ControlCommand& c){ControlResult r{};r.type=ControlResultType::Accepted;std::strncpy(r.messageId,c.messageId,sizeof(r.messageId)-1);std::strncpy(r.name,c.name,sizeof(r.name)-1);r.startedUptimeMs=active.startedUptimeMs;r.durationMs=active.timeoutMs;r.intervalMs=active.intervalMs;r.lastMeasurementAgeHours=c.lastMeasurementAgeHours;r.solenoidOpen=app.solenoid.isOpen();r.commandHash=c.commandHash;pushRequiredResult(r);}
void rejected(const ControlCommand& c,const char*code,const char*reason){ControlResult r{};r.type=ControlResultType::Rejected;std::strncpy(r.messageId,c.messageId,sizeof(r.messageId)-1);std::strncpy(r.name,c.name,sizeof(r.name)-1);std::strncpy(r.code,code,sizeof(r.code)-1);std::strncpy(r.reason,reason,sizeof(r.reason)-1);r.solenoidOpen=app.solenoid.isOpen();r.commandHash=c.commandHash;pushRequiredResult(r);}
void terminal(const char*id,const char*name,bool success,const char*code,const char*reason,const char*related=nullptr,CommandPayloadHash commandHash={}){ControlResult r{};r.type=success?ControlResultType::Completed:ControlResultType::Failed;std::strncpy(r.messageId,id,sizeof(r.messageId)-1);std::strncpy(r.name,name,sizeof(r.name)-1);if(code)std::strncpy(r.code,code,sizeof(r.code)-1);if(reason)std::strncpy(r.reason,reason,sizeof(r.reason)-1);if(related)std::strncpy(r.relatedMessageId,related,sizeof(r.relatedMessageId)-1);r.startedUptimeMs=active.startedUptimeMs;r.durationMs=static_cast<uint32_t>(millis()-active.startedUptimeMs);r.sampleCount=active.type==OperationType::Stream?active.sentSamples:measurement.sampleCount();r.sample=success&&active.type==OperationType::Measurement?measurement.windowMeanSample():measurement.lastSample();r.stability=measurement.stability();r.calibrationFactor=controlConfig.calibration.factor;r.nitrogenPercent=measurement.nitrogenPercent();r.solenoidOpen=app.solenoid.isOpen();r.flowStarted=measurementFlowStarted;r.commandHash=commandPayloadHashEmpty(commandHash)?active.commandHash:commandHash;pushRequiredResult(r);terminalPending=true;if(pendingTerminalCount<2){std::strncpy(pendingTerminalIds[pendingTerminalCount],id,36);++pendingTerminalCount;}}
void alarm(const char*code,const char*reason,bool raised,uint32_t durationMs=0,uint16_t sampleCount=0){ControlResult r{};r.type=raised?ControlResultType::AlarmRaised:ControlResultType::AlarmCleared;std::strncpy(r.code,code,sizeof(r.code)-1);std::strncpy(r.reason,reason,sizeof(r.reason)-1);r.sample=latest;r.solenoidOpen=app.solenoid.isOpen();r.durationMs=durationMs;r.sampleCount=sampleCount;pushRequiredResult(r);}
void sensorStatus(ControlResultType type,const char*code,uint32_t duration,uint16_t count,const char*rawFrame=nullptr){ControlResult r{};r.type=type;if(code)std::strncpy(r.code,code,sizeof(r.code)-1);if(rawFrame)std::strncpy(r.rawFrame,rawFrame,sizeof(r.rawFrame)-1);r.durationMs=duration;r.sampleCount=count;pushResult(r);}
void completeOperationAfterPersist(){active={};measurement.reset();calibrationWindow.reset();calibrationMetrics={};calibrationIdleHours=0.0F;measurementFlowStarted=false;terminalPending=false;pendingTerminalCount=0;std::memset(pendingTerminalIds,0,sizeof(pendingTerminalIds));if(!app.runtimeStore.clearOperation())app.storageFaultLatched=true;if((pressure.tripLatched()||sensorFaultLatched||app.storageFaultLatched)&&fsm.state()!=MachineState::Error){transition(MachineState::Error,pressure.tripLatched()?"pressure_fault_latched":(sensorFaultLatched?"sensor_fault_latched":"storage_fault"),nullptr);}else if(!pressure.tripLatched()&&!sensorFaultLatched&&(fsm.state()==MachineState::MeasurementFinalizing||fsm.state()==MachineState::CalibrationSampling||fsm.state()==MachineState::CalibrationPrecheck)){transition(MachineState::Idle,"terminal_persisted",nullptr);}updateSnapshot();}
void handlePersistAck(const ControlCommand& c){for(uint8_t i=0;i<pendingTerminalCount;++i){if(pendingTerminalIds[i][0]&&std::strcmp(pendingTerminalIds[i],c.targetOperationId)==0){pendingTerminalIds[i][0]='\0';}}bool remains=false;for(uint8_t i=0;i<pendingTerminalCount;++i)remains=remains||pendingTerminalIds[i][0];if(!remains&&terminalPending)completeOperationAfterPersist();}

void failForPressure(const char*code){
    app.solenoid.close();
    if(std::strcmp(code,errors::PRESSURE_SENSOR_INVALID_DURING_FLOW)==0)invalidFlowRecoverySamples=0;
    app.runtimeStore.load(runtime);
    runtime.pressureFaultLatched=true;std::strncpy(runtime.pressureFaultCode,code,sizeof(runtime.pressureFaultCode)-1);runtime.tripPressureMbar=latest.pressureMbar;runtime.tripUptimeMs=millis();if(!app.runtimeStore.setPressureFault(true,code,latest.pressureMbar,runtime.tripUptimeMs))app.storageFaultLatched=true;
    if(active.type==OperationType::Measurement&&!terminalPending){transition(MachineState::MeasurementFinalizing,"pressure_trip",active.messageId);terminal(active.messageId,active.name,false,code,"Pressure safety menghentikan measurement.");}
    transition(MachineState::Error,"pressure_trip",active.messageId);
    alarm(code,"Pressure safety fault dilatch.",true);buzzer(BuzzerPattern::OverpressureTrip,110);lastTripBuzzerMs=millis();tripBuzzerStarted=true;updateSnapshot();
}

void failNonFlowSensorOperation(const char*reason){if(terminalPending)return;if(active.type==OperationType::Stream||active.type==OperationType::CalibrationAuto)terminal(active.messageId,active.name,false,errors::SENSOR_FRAME_TIMEOUT,reason);}

void handleStorageFault(){
    if(!app.storageFaultLatched)return;
    app.solenoid.close();measurementPrecheckPending=false;
    if(active.type!=OperationType::None&&!terminalPending)
        terminal(active.messageId,active.name,false,"OUTBOX_STORAGE_ERROR","Storage fault: operasi dihentikan dan valve closed.");
    if(fsm.state()!=MachineState::Error)transition(MachineState::Error,"storage_fault",nullptr);
    updateSnapshot();
}

void handleCommand(const ControlCommand& c){
    const uint32_t now=millis();
    if(c.action==ControlAction::TerminalPersisted){handlePersistAck(c);return;}
    if(c.action==ControlAction::CancelMeasurement){
        if(terminalPending||active.type!=OperationType::Measurement){rejected(c,errors::OPERATION_NOT_ACTIVE,"Tidak ada measurement aktif.");return;}
        if(std::strcmp(c.targetOperationId,active.messageId)!=0){rejected(c,errors::OPERATION_ID_MISMATCH,"Target berbeda dari measurement aktif.");return;}
        app.solenoid.close();transition(MachineState::MeasurementFinalizing,"cancelled",active.messageId);terminal(active.messageId,active.name,false,errors::MEASUREMENT_CANCELLED,c.reason,c.messageId);terminal(c.messageId,"measurement.cancel",true,nullptr,c.reason,active.messageId,c.commandHash);buzzer(BuzzerPattern::MeasurementFailed,80);return;
    }
    if(c.action==ControlAction::StopStream){
        if(terminalPending||active.type!=OperationType::Stream){rejected(c,errors::OPERATION_NOT_ACTIVE,"Tidak ada stream aktif.");return;}
        if(std::strcmp(c.targetOperationId,active.messageId)!=0){rejected(c,errors::OPERATION_ID_MISMATCH,"Target berbeda dari stream aktif.");return;}
        terminal(active.messageId,active.name,true,nullptr,"command",c.messageId);terminal(c.messageId,"sensor.stream.stop",true,nullptr,"command",active.messageId,c.commandHash);return;
    }
    if(app.storageFaultLatched){rejected(c,"OUTBOX_STORAGE_ERROR","Storage fault memblok operasi baru; maintenance diperlukan.");return;}
    if(active.type!=OperationType::None||terminalPending||(fsm.state()!=MachineState::Idle&&c.action!=ControlAction::ResetFault)){rejected(c,errors::DEVICE_BUSY,"Operasi lain sedang aktif.");return;}
    if(c.action==ControlAction::StartMeasurement){
        if(!pressure.safeToStart(latest,now,controlConfig.sensor.max_frame_age_ms)){rejected(c,errors::PRESSURE_NOT_SAFE_TO_START,"Pressure atau sample belum aman untuk membuka valve.");return;}
        active.type=OperationType::Measurement;std::strncpy(active.messageId,c.messageId,36);std::strncpy(active.name,c.name,39);active.startedUptimeMs=now;active.timeoutMs=c.timeoutMs;active.intervalMs=c.intervalMs;active.emitSamples=c.emitSamples;active.commandHash=c.commandHash;measurement.configure(controlConfig);measurement.start(c,now);active.commandHash=c.commandHash;if(!persistActive(PendingPhase::Active)){active={};measurement.reset();app.storageFaultLatched=true;rejected(c,"OUTBOX_STORAGE_ERROR","Active-operation record gagal disimpan; operasi tidak dimulai.");return;}transition(MachineState::MeasurementPrecheck,"command_accepted",c.messageId);measurementPrecheckPending=true;accepted(c);return;
    }
    if(c.action==ControlAction::StartStream){
        active.type=OperationType::Stream;std::strncpy(active.messageId,c.messageId,36);std::strncpy(active.name,c.name,39);active.startedUptimeMs=now;active.timeoutMs=c.durationMs;active.intervalMs=c.intervalMs;active.lastEmitUptimeMs=now;active.maxSamples=c.maxSamples;active.commandHash=c.commandHash;if(!persistActive(PendingPhase::Active)){active={};measurement.reset();app.storageFaultLatched=true;rejected(c,"OUTBOX_STORAGE_ERROR","Active-operation record gagal disimpan; operasi tidak dimulai.");return;}accepted(c);updateSnapshot();return;
    }
    if(c.action==ControlAction::StartAutoCalibration){
        active.type=OperationType::CalibrationAuto;std::strncpy(active.messageId,c.messageId,36);std::strncpy(active.name,c.name,39);active.startedUptimeMs=now;active.timeoutMs=c.timeoutMs;active.commandHash=c.commandHash;calibrationIdleHours=c.lastMeasurementAgeHours;calibrationMetrics={};if(!persistActive(PendingPhase::Active)){active={};measurement.reset();calibrationIdleHours=0.0F;app.storageFaultLatched=true;rejected(c,"OUTBOX_STORAGE_ERROR","Active-operation record gagal disimpan; operasi tidak dimulai.");return;}calibrationWindow.configure(controlConfig.stability);transition(MachineState::CalibrationPrecheck,"command_accepted",c.messageId);accepted(c);transition(MachineState::CalibrationSampling,"ambient_assumption_acknowledged",c.messageId);return;
    }
    if(c.action==ControlAction::ResetFault){
        const bool wantsPressure=(c.faultResetMask&faultmask::Pressure)!=0;const bool wantsSensor=(c.faultResetMask&faultmask::Sensor)!=0;const bool clearPressure=wantsPressure&&pressure.tripLatched();const bool clearSensor=wantsSensor&&sensorFaultLatched;if(!clearPressure&&!clearSensor){rejected(c,errors::OPERATION_NOT_ACTIVE,"Fault yang diminta tidak sedang aktif.");return;}if(clearSensor&&(sensorLost||!latest.valid||static_cast<uint32_t>(now-latest.capturedUptimeMs)>controlConfig.sensor.max_frame_age_ms)){rejected(c,errors::SENSOR_FRAME_TIMEOUT,"Sensor belum kembali valid/fresh.");return;}app.runtimeStore.load(runtime);const bool invalidFlowFault=std::strcmp(runtime.pressureFaultCode,errors::PRESSURE_SENSOR_INVALID_DURING_FLOW)==0;if(clearPressure){if(sensorFaultLatched&&!clearSensor){rejected(c,errors::PRESSURE_NOT_SAFE_TO_RESET,"Fault sensor lain masih aktif.");return;}const bool eligible=invalidFlowFault?invalidFlowRecoverySamples>=3:pressure.resetEligible();if(!eligible){rejected(c,errors::PRESSURE_NOT_SAFE_TO_RESET,invalidFlowFault?"Belum ada tiga frame pressure valid/fresh berturut-turut.":"Pressure clear window belum terpenuhi.");return;}}ControlResult result{};result.type=ControlResultType::Completed;std::strncpy(result.messageId,c.messageId,36);std::strncpy(result.name,"fault.reset",39);std::strncpy(result.reason,c.reason,119);result.commandHash=c.commandHash;result.sample=latest;result.solenoidOpen=false;if(clearPressure){if(!app.runtimeStore.setPressureFault(false,"",latest.pressureMbar,now)){app.storageFaultLatched=true;rejected(c,"OUTBOX_STORAGE_ERROR","Pressure latch gagal disimpan; fault tetap aktif.");return;}pressure.clearLatch(invalidFlowFault);invalidFlowRecoverySamples=0;runtime.pressureFaultLatched=false;result.clearedPressure=true;std::strncpy(result.pressureFaultCode,runtime.pressureFaultCode[0]?runtime.pressureFaultCode:errors::PRESSURE_OVER_LIMIT,39);runtime.pressureFaultCode[0]='\0';}if(clearSensor){sensorFaultLatched=false;result.clearedSensor=true;}result.remainingPressure=pressure.tripLatched();result.remainingSensor=sensorFaultLatched;if(!result.remainingPressure&&!result.remainingSensor&&fsm.state()==MachineState::Error)transition(MachineState::Idle,"manual_fault_reset",c.messageId);pushRequiredResult(result);terminalPending=true;if(pendingTerminalCount<2){std::strncpy(pendingTerminalIds[pendingTerminalCount],c.messageId,36);++pendingTerminalCount;}if(clearPressure)alarm(result.pressureFaultCode,"Manual pressure fault reset setelah syarat aman terpenuhi.",false);if(clearSensor)alarm(errors::SENSOR_FRAME_TIMEOUT,"Manual sensor fault reset setelah sensor valid kembali.",false);return;
    }
    if(c.action==ControlAction::PrepareRestart){active.type=OperationType::Restart;std::strncpy(active.messageId,c.messageId,36);std::strncpy(active.name,c.name,39);active.startedUptimeMs=now;active.timeoutMs=c.timeoutMs;active.commandHash=c.commandHash;app.runtimeStore.load(runtime);runtime.operation=active;runtime.phase=PendingPhase::RestartRequested;std::strncpy(runtime.previousBootId,app.bootId,sizeof(runtime.previousBootId)-1);std::strncpy(runtime.operationReason,c.reason,sizeof(runtime.operationReason)-1);if(!app.runtimeStore.saveOperation(runtime)){active={};app.storageFaultLatched=true;rejected(c,"OUTBOX_STORAGE_ERROR","Restart record gagal dipersist.");return;}transition(MachineState::Restarting,"restart_requested",c.messageId);accepted(c);return;}
    rejected(c,errors::SCHEMA_VALIDATION_FAILED,"Control action tidak didukung.");
}

void handleSample(const SensorSample& incoming){
    const uint32_t now=millis();if(sensorLost){sensorStatus(ControlResultType::SensorConnectionRestored,nullptr,static_cast<uint32_t>(now-sensorLostStartedMs),0);sensorLost=false;}lastValidSensorMs=now;consecutiveSensorErrors=0;latest=incoming;latest.oxygenCalibratedPercent=incoming.oxygenRawPercent*controlConfig.calibration.factor;if(pressure.tripLatched()&&std::strcmp(runtime.pressureFaultCode,errors::PRESSURE_SENSOR_INVALID_DURING_FLOW)==0){if(latest.valid&&std::isfinite(latest.pressureMbar)&&latest.pressureMbar>=500.0F&&latest.pressureMbar<=1200.0F){if(invalidFlowRecoverySamples<3)++invalidFlowRecoverySamples;}else invalidFlowRecoverySamples=0;}const auto decision=pressure.evaluate(latest,app.solenoid.isOpen(),now);
    if(decision==PressureDecision::Trip){failForPressure(errors::PRESSURE_OVER_LIMIT);return;}if(decision==PressureDecision::InvalidDuringFlow){failForPressure(errors::PRESSURE_SENSOR_INVALID_DURING_FLOW);return;}if(decision==PressureDecision::WarningRaised){alarm(errors::PRESSURE_WARNING,"Pressure memasuki warning region.",true);buzzer(BuzzerPattern::PressureWarning,75);lastWarningBuzzerMs=now;}if(decision==PressureDecision::WarningCleared)alarm(errors::PRESSURE_WARNING,"Pressure warning cleared.",false);
    if(terminalPending){updateSnapshot();return;}
    if(measurementPrecheckPending&&active.type==OperationType::Measurement){measurementPrecheckPending=false;if(measurement.timedOut(now)||app.storageFaultLatched||!pressure.safeToStart(latest,now,controlConfig.sensor.max_frame_age_ms)||!app.solenoid.open()){app.solenoid.close();transition(MachineState::MeasurementFinalizing,"precheck_failed",active.messageId);terminal(active.messageId,active.name,false,errors::MEASUREMENT_PRECHECK_FAILED,"Precheck berubah tidak aman sebelum valve dibuka.");return;}transition(MachineState::MeasurementSampling,"precheck_passed",active.messageId);}
    if(active.type==OperationType::Measurement&&fsm.state()==MachineState::MeasurementSampling){measurementFlowStarted=true;const auto m=measurement.addSample(latest,now);active=measurement.operation();if(m.stable){app.solenoid.close();transition(MachineState::MeasurementFinalizing,"stability_reached",active.messageId);terminal(active.messageId,active.name,true,nullptr,"stable");buzzer(BuzzerPattern::MeasurementDone,50);}}
    if(active.type==OperationType::CalibrationAuto){const auto m=calibrationWindow.add(latest.oxygenRawPercent,now);calibrationMetrics=m;if(m.stable){const auto result=CalibrationEngine::calculateAuto(m.mean,20.95F,controlConfig.calibration.factor,controlConfig.calibration);if(!result.valid){terminal(active.messageId,active.name,false,errors::CALIBRATION_FACTOR_OUT_OF_RANGE,"Candidate factor tidak valid.");}else{ControlResult r{};r.type=ControlResultType::Completed;std::strncpy(r.messageId,active.messageId,36);std::strncpy(r.name,active.name,39);r.sample=latest;r.stability=m;r.calibrationFactor=result.newFactor;r.commandHash=active.commandHash;pushRequiredResult(r);terminalPending=true;std::strncpy(pendingTerminalIds[0],active.messageId,36);pendingTerminalCount=1;buzzer(BuzzerPattern::CalibrationDone,50);}}}
    updateSnapshot();
}

bool latestSampleFresh(uint32_t now){
    return !sensorLost&&latest.valid&&
        static_cast<uint32_t>(now-latest.capturedUptimeMs)<=controlConfig.sensor.max_frame_age_ms;
}

void emitScheduledSample(uint32_t now){
    if(terminalPending||!latestSampleFresh(now))return;
    if(active.type==OperationType::Measurement&&fsm.state()==MachineState::MeasurementSampling&&
       measurement.sampleCount()>0&&measurement.shouldEmit(now)){
        ControlResult r{};r.type=ControlResultType::ProgressSample;
        std::strncpy(r.messageId,active.messageId,36);std::strncpy(r.name,active.name,39);
        r.sample=measurement.lastSample();r.stability=measurement.stability();r.sampleCount=measurement.sampleCount();
        pushResult(r);measurement.markEmitted(now);active=measurement.operation();
        return;
    }
    if(active.type==OperationType::Stream&&
       SampleEventCadence::consumeDue(now,active.intervalMs,active.lastEmitUptimeMs)){
        if(active.sentSamples<65535)++active.sentSamples;
        ControlResult r{};r.type=ControlResultType::ProgressSample;
        std::strncpy(r.messageId,active.messageId,36);std::strncpy(r.name,active.name,39);
        r.sample=latest;r.sampleCount=active.sentSamples;pushResult(r);
        if(active.sentSamples>=active.maxSamples)
            terminal(active.messageId,active.name,true,nullptr,"max_samples_reached");
    }
}

void tick(){
    refreshConfig();
    const uint32_t now=millis();
    handleStorageFault();
    const bool stale=static_cast<uint32_t>(now-lastValidSensorMs)>controlConfig.sensor.frame_timeout_ms;
    if(stale&&!sensorLost){
        const uint32_t age=static_cast<uint32_t>(now-lastValidSensorMs);
        sensorLost=true;sensorFaultLatched=true;sensorLostStartedMs=now;
        sensorStatus(ControlResultType::SensorConnectionLost,nullptr,age,0);
        alarm(errors::SENSOR_FRAME_TIMEOUT,"Frame LuminOx tidak diterima melewati timeout.",true,age);
        if(!app.solenoid.isOpen())failNonFlowSensorOperation("Sensor timeout menghentikan operasi non-flow.");
        if(!app.solenoid.isOpen()&&active.type==OperationType::None&&fsm.state()!=MachineState::Error)
            transition(MachineState::Error,"sensor_frame_timeout",nullptr);
    }
    if(app.solenoid.isOpen()&&stale){failForPressure(errors::PRESSURE_SENSOR_INVALID_DURING_FLOW);return;}

    const bool criticalLatched=sensorFaultLatched||app.storageFaultLatched.load();
    if(pressure.tripLatched()){
        if(!tripBuzzerStarted||static_cast<uint32_t>(now-lastTripBuzzerMs)>=5000U){
            buzzer(BuzzerPattern::OverpressureTrip,110);lastTripBuzzerMs=now;tripBuzzerStarted=true;
        }
    }else{
        tripBuzzerStarted=false;
        if(criticalLatched){
            if(!criticalBuzzerStarted||static_cast<uint32_t>(now-lastCriticalBuzzerMs)>=10000U){
                buzzer(BuzzerPattern::CriticalAlarm,100);lastCriticalBuzzerMs=now;criticalBuzzerStarted=true;
            }
        }else{
            criticalBuzzerStarted=false;
            if(pressure.warningActive()&&static_cast<uint32_t>(now-lastWarningBuzzerMs)>=30000U){
                buzzer(BuzzerPattern::PressureWarning,75);lastWarningBuzzerMs=now;
            }
        }
    }

    emitScheduledSample(now);
    if(active.type==OperationType::Measurement&&measurement.timedOut(now)&&!terminalPending){app.solenoid.close();transition(MachineState::MeasurementFinalizing,"timeout",active.messageId);terminal(active.messageId,active.name,false,errors::MEASUREMENT_STABILITY_TIMEOUT,"Stability tidak tercapai sebelum timeout.");buzzer(BuzzerPattern::MeasurementFailed,80);}
    if(active.type==OperationType::Stream&&!terminalPending&&static_cast<uint32_t>(now-active.startedUptimeMs)>=active.timeoutMs)terminal(active.messageId,active.name,true,nullptr,"duration_reached");
    if(active.type==OperationType::CalibrationAuto&&!terminalPending&&static_cast<uint32_t>(now-active.startedUptimeMs)>=active.timeoutMs)terminal(active.messageId,active.name,false,errors::CALIBRATION_NOT_STABLE,"Calibration tidak stabil sebelum timeout.");
    if(active.type==OperationType::Restart&&static_cast<uint32_t>(now-active.startedUptimeMs)>=active.timeoutMs){app.solenoid.close();runtime.phase=PendingPhase::RestartArmed;if(!app.runtimeStore.saveOperation(runtime)){app.storageFaultLatched=true;terminal(active.messageId,active.name,false,"OUTBOX_STORAGE_ERROR","Restart armed gagal dipersist.");return;}esp_restart();}
}

void task(void*){
    app.copyConfig(controlConfig);appliedConfigGeneration=app.configGeneration();pressure.configure(controlConfig.pressure);measurement.configure(controlConfig);calibrationWindow.configure(controlConfig.stability);app.runtimeStore.load(runtime);pressure.restoreLatch(runtime.pressureFaultLatched);fsm.transition(runtime.pressureFaultLatched?MachineState::Error:MachineState::Idle);lastValidSensorMs=millis();updateSnapshot();TickType_t last=xTaskGetTickCount();for(;;){ControlCommand command{};while(xQueueReceive(app.controlCommandQueue,&command,0)==pdTRUE)handleCommand(command);SensorSafetySignal safety{};while(xQueueReceive(app.sensorSafetyQueue,&safety,0)==pdTRUE){if(consecutiveSensorErrors<65535)++consecutiveSensorErrors;const char*code=safety.reason==SensorSafetyReason::StatusError?errors::LUMINOX_STATUS_ERROR:(safety.reason==SensorSafetyReason::PressureOutOfRange?errors::LUMINOX_VALUE_OUT_OF_RANGE:errors::LUMINOX_INVALID_FRAME);if(app.solenoid.isOpen()){failForPressure(errors::PRESSURE_SENSOR_INVALID_DURING_FLOW);}else if(consecutiveSensorErrors==3){sensorFaultLatched=true;sensorStatus(ControlResultType::SensorError,code,0,consecutiveSensorErrors,safety.rawFrame);alarm(errors::SENSOR_FRAME_TIMEOUT,"Tiga frame LuminOx berturut-turut tidak valid.",true,0,consecutiveSensorErrors);failNonFlowSensorOperation("Frame sensor invalid beruntun menghentikan operasi non-flow.");if(active.type==OperationType::None&&fsm.state()!=MachineState::Error)transition(MachineState::Error,"sensor_protocol_fault",nullptr);}}SensorSample sample{};while(xQueueReceive(app.sensorSampleQueue,&sample,0)==pdTRUE)handleSample(sample);tick();minimumFreeStackBytes.store(static_cast<uint32_t>(uxTaskGetStackHighWaterMark(nullptr)),std::memory_order_relaxed);vTaskDelayUntil(&last,pdMS_TO_TICKS(taskcfg::CONTROL_TICK_MS));}}
}

uint32_t controlStackHighWaterMarkBytes(){return minimumFreeStackBytes.load(std::memory_order_relaxed);}

bool startControlTask(){TaskHandle_t handle=nullptr;return xTaskCreatePinnedToCore(task,"ControlTask",taskcfg::CONTROL_STACK,nullptr,taskcfg::CONTROL_PRIORITY,&handle,taskcfg::CONTROL_CORE)==pdPASS;}
