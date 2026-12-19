#include "ui/lcd_renderer.h"

#include <algorithm>
#include <cmath>
#include <cstdarg>
#include <cstdio>
#include <cstring>

namespace {
constexpr uint8_t LCD_COLUMNS = 20;

void setLine(LcdFrame& frame,uint8_t row,const char*format,...){
    if(row>=4)return;
    // vsnprintf still reports the full required length, so a 21-byte scratch
    // buffer is enough to render or mark every 20-column overflow. Keeping it
    // bounded also protects the 3072-byte LcdDebugTask stack budget.
    char formatted[LCD_COLUMNS+1U]{};
    va_list args;
    va_start(args,format);
    const int length=std::vsnprintf(formatted,sizeof(formatted),format,args);
    va_end(args);
    std::memset(frame.lines[row],' ',LCD_COLUMNS);
    frame.lines[row][LCD_COLUMNS]='\0';
    if(length<=0)return;
    const size_t available=static_cast<size_t>(length)>LCD_COLUMNS?LCD_COLUMNS:static_cast<size_t>(length);
    if(static_cast<size_t>(length)>LCD_COLUMNS){
        std::memcpy(frame.lines[row],formatted,LCD_COLUMNS-1U);
        frame.lines[row][LCD_COLUMNS-1U]='>';
    }else{
        std::memcpy(frame.lines[row],formatted,available);
    }
}

char wifiIndicator(const LcdViewModel& view){return view.wifiConnected?'+':(view.wifiConnecting?'~':'-');}
char mqttIndicator(const LcdViewModel& view){return view.mqttConnected?'+':(view.mqttConnecting?'~':'-');}

void header(LcdFrame& frame,const LcdViewModel& view,const char*label){
    setLine(frame,0,"%-14.14s W%c M%c",label,wifiIndicator(view),mqttIndicator(view));
}

bool noticeActive(const LcdViewModel& view){
    return view.notice.type!=DisplayNoticeType::None&&
           static_cast<uint32_t>(view.nowMs-view.notice.startedUptimeMs)<view.notice.durationMs;
}

bool sampleFresh(const SensorSample& sample,const LcdViewModel& view,const AppConfig& config){
    return sample.valid&&static_cast<uint32_t>(view.nowMs-sample.capturedUptimeMs)<=config.sensor.max_frame_age_ms;
}

float nitrogen(float oxygen,const AppConfig& config){
    return std::max(0.0F,100.0F-oxygen-config.measurement.other_gases_percent);
}

void oxygenNitrogenLine(LcdFrame& frame,uint8_t row,const SensorSample& sample,bool available,const AppConfig& config){
    if(!available){setLine(frame,row,"O2:--.--%% N2:--.--%%");return;}
    setLine(frame,row,"O2:%05.2f%% N2:%05.2f%%",sample.oxygenCalibratedPercent,nitrogen(sample.oxygenCalibratedPercent,config));
}

const char* upperSlot(const char*slot){
    if(std::strcmp(slot,"primary")==0)return "PRIMARY";
    if(std::strcmp(slot,"backup")==0)return "BACKUP";
    if(std::strcmp(slot,"factory")==0)return "FACTORY";
    return "NONE";
}

void uptimeLine(LcdFrame& frame,uint8_t row,uint64_t uptimeMs){
    const uint64_t totalSeconds=uptimeMs/1000ULL;
    const uint64_t days=totalSeconds/86400ULL;
    const uint32_t hours=static_cast<uint32_t>((totalSeconds/3600ULL)%24ULL);
    const uint32_t minutes=static_cast<uint32_t>((totalSeconds/60ULL)%60ULL);
    const uint32_t seconds=static_cast<uint32_t>(totalSeconds%60ULL);
    if(days>99U)setLine(frame,row,"Up:99d+ %02lu:%02lu:%02lu",static_cast<unsigned long>(hours),static_cast<unsigned long>(minutes),static_cast<unsigned long>(seconds));
    else setLine(frame,row,"Up:%02lud %02lu:%02lu:%02lu",static_cast<unsigned long>(days),static_cast<unsigned long>(hours),static_cast<unsigned long>(minutes),static_cast<unsigned long>(seconds));
}

void commonCarousel(LcdFrame& frame,const LcdViewModel& view,const AppConfig& config,uint8_t page){
    switch(page%8U){
        case 0:setLine(frame,3,view.wifiConnected?"IP:%s":"IP:--",view.ipAddress);break;
        case 1:uptimeLine(frame,3,view.uptimeMs);break;
        case 2:
            if(view.completedMeasurementCountValid)setLine(frame,3,"Count:%06lu",static_cast<unsigned long>(view.completedMeasurementCount));
            else setLine(frame,3,"Count:------");
            break;
        case 3:setLine(frame,3,"RSSI:%d P:%s",view.rssiDbm,upperSlot(view.wifiSlot));break;
        case 4:setLine(frame,3,"FW:%s CFG:%04lu",view.firmwareVersion,static_cast<unsigned long>(config.revision));break;
        case 5:setLine(frame,3,"Heap:%03lu Min:%03luKB",static_cast<unsigned long>(view.freeHeapBytes/1024U),static_cast<unsigned long>(view.minimumFreeHeapBytes/1024U));break;
        case 6:setLine(frame,3,"MAC:%s",view.hardwareId);break;
        default:setLine(frame,3,"Outbox:%02u Alarm:%02u",view.outboxCount,view.activeAlarmCount);break;
    }
}

void renderPressureTrip(LcdFrame& frame,const LcdViewModel& view,const AppConfig& config,uint8_t page){
    header(frame,view,"OVERPRESS");
    if(view.sensor.valid)setLine(frame,1,"P:%04.0f Trip:%u",view.sensor.pressureMbar,config.pressure.pressure_trip_mbar);
    else setLine(frame,1,"P:---- Trip:%u",config.pressure.pressure_trip_mbar);
    setLine(frame,2,view.solenoidOpen?"VALVE:!UNSAFE!":"Valve:C  LATCHED");
    if(page%4U==0)setLine(frame,3,"RESET AFTER P<=%u",config.pressure.pressure_clear_mbar);
    else if(page%4U==1)setLine(frame,3,"CHECK REGULATOR");
    else if(page%4U==2)setLine(frame,3,"CLEAR:%lus",static_cast<unsigned long>(config.pressure.pressure_clear_duration_ms/1000U));
    else setLine(frame,3,view.pressureResetEligible?"RESET ELIGIBLE":"RESET NOT READY");
}

void renderError(LcdFrame& frame,const LcdViewModel& view,uint8_t page){
    header(frame,view,"ERROR");
    const char*code=view.storageFaultLatched?"STORAGE FAULT":
                     (view.sensorFaultLatched?"SENSOR FRAME TIMEOUT":
                     (view.pressureFaultCode[0]?view.pressureFaultCode:"CRITICAL FAULT"));
    if(page%3U==0)setLine(frame,1,"%s",code);
    else if(page%3U==1)setLine(frame,1,"Code page %u/3",static_cast<unsigned>((page%3U)+1U));
    else setLine(frame,1,"CHECK DASHBOARD");
    setLine(frame,2,view.solenoidOpen?"VALVE:!UNSAFE!":"Valve:C Latched:YES");
    setLine(frame,3,"Reset after cause OK");
}

void renderPressureWarning(LcdFrame& frame,const LcdViewModel& view,const AppConfig& config){
    header(frame,view,"PRESS WARN");
    if(view.sensor.valid)setLine(frame,1,"P:%04.0f Trip:%u",view.sensor.pressureMbar,config.pressure.pressure_trip_mbar);
    else setLine(frame,1,"P:---- Trip:%u",config.pressure.pressure_trip_mbar);
    setLine(frame,2,"Valve:%c Continue",view.solenoidOpen?'O':'C');
    setLine(frame,3,"Warn:%u ABS mbar",config.pressure.pressure_warning_mbar);
}

void renderOta(LcdFrame& frame,const LcdViewModel& view,uint8_t page){
    OtaDisplayPhase phase=view.ota.phase;
    if(phase==OtaDisplayPhase::None){
        if(view.state==MachineState::OtaPrecheck)phase=OtaDisplayPhase::Precheck;
        else if(view.state==MachineState::OtaDownloading)phase=OtaDisplayPhase::Downloading;
        else if(view.state==MachineState::OtaVerifying)phase=OtaDisplayPhase::Verifying;
        else if(view.state==MachineState::Restarting)phase=OtaDisplayPhase::Restarting;
    }
    if(phase==OtaDisplayPhase::Precheck){
        header(frame,view,"OTA PRECHECK");
        setLine(frame,1,"Valve:%c Idle:%s",view.solenoidOpen?'O':'C',view.state==MachineState::Idle?"OK":"NO");
        setLine(frame,2,"From:%s",view.ota.previousVersion);
        setLine(frame,3,"To:%s",view.ota.targetVersion);
        return;
    }
    if(phase==OtaDisplayPhase::Downloading){
        header(frame,view,"OTA DOWNLOAD");
        setLine(frame,1,"Progress:%03u%%",view.ota.percent);
        setLine(frame,2,"%lu/%lu B",static_cast<unsigned long>(view.ota.downloadedBytes),static_cast<unsigned long>(view.ota.totalBytes));
        if(page%2U==0)setLine(frame,3,"Heap:%03luKB",static_cast<unsigned long>(view.freeHeapBytes/1024U));
        else setLine(frame,3,"Elapsed:%lus",static_cast<unsigned long>((view.nowMs-view.ota.phaseStartedUptimeMs)/1000U));
        return;
    }
    if(phase==OtaDisplayPhase::Restarting||view.state==MachineState::Restarting){
        header(frame,view,"RESTARTING");
        setLine(frame,1,"Valve:%c Image:VALID",view.solenoidOpen?'O':'C');
        if(view.ota.targetVersion[0])setLine(frame,2,"Target:%s",view.ota.targetVersion);
        else setLine(frame,2,"Safe restart armed");
        const uint32_t elapsed=static_cast<uint32_t>(view.nowMs-view.ota.phaseStartedUptimeMs);
        const uint32_t remaining=elapsed>=view.ota.rebootDelayMs?0U:(view.ota.rebootDelayMs-elapsed+999U)/1000U;
        setLine(frame,3,"Reboot in:%02lus",static_cast<unsigned long>(remaining));
        return;
    }
    header(frame,view,"OTA VERIFY");
    setLine(frame,1,"Size:OK SHA:CHECK");
    setLine(frame,2,"Image:CHECK");
    setLine(frame,3,"DO NOT POWER OFF");
}

void renderNotice(LcdFrame& frame,const LcdViewModel& view,const AppConfig& config){
    const auto&type=view.notice.type;
    if(type==DisplayNoticeType::MeasurementDone){
        header(frame,view,"MEASURE DONE");
        oxygenNitrogenLine(frame,1,view.notice.sample,view.notice.sample.valid,config);
        setLine(frame,2,"Quality:STABLE");
        setLine(frame,3,"Dur:%lus Samp:%u",static_cast<unsigned long>(view.notice.operationDurationMs/1000U),view.notice.sampleCount);
        return;
    }
    if(type==DisplayNoticeType::CalibrationDone){
        header(frame,view,"CAL DONE");
        setLine(frame,1,"Old:%.6f",view.notice.previousFactor);
        setLine(frame,2,"New:%.6f",view.notice.newFactor);
        setLine(frame,3,"Saved:NVS OK");
        return;
    }
    header(frame,view,"ERROR");
    setLine(frame,1,"%s",view.notice.code[0]?view.notice.code:"OPERATION FAILED");
    setLine(frame,2,"Valve:%c Latched:NO",view.solenoidOpen?'O':'C');
    setLine(frame,3,"CHECK DASHBOARD");
}

void renderMeasurement(LcdFrame& frame,const LcdViewModel& view,const AppConfig& config,uint8_t page){
    if(view.state==MachineState::MeasurementPrecheck){
        header(frame,view,"MEAS PRECHK");
        setLine(frame,1,"Sensor:%s Valve:%c",sampleFresh(view.sensor,view,config)?"OK":"WAIT",view.solenoidOpen?'O':'C');
        setLine(frame,2,"Timeout:%lus",static_cast<unsigned long>(view.operation.timeoutMs/1000U));
        static constexpr const char*checks[]={"SENSOR","CONFIG","FAULT","INTERLOCK"};
        setLine(frame,3,"Check:%s",checks[page%4U]);
        return;
    }
    if(view.state==MachineState::MeasurementFinalizing){
        header(frame,view,"MEAS FINAL");
        setLine(frame,1,"Valve:%c Save:...",view.solenoidOpen?'O':'C');
        const SensorSample&mean=view.measurementMean.valid?view.measurementMean:view.sensor;
        if(mean.valid)setLine(frame,2,"N2:%05.2f%% STABLE",nitrogen(mean.oxygenCalibratedPercent,config));
        else setLine(frame,2,"N2:--.--%% PENDING");
        static constexpr const char*results[]={"CALCULATE","SAVE","QUEUE","DONE"};
        setLine(frame,3,"Result:%s",results[page%4U]);
        return;
    }
    header(frame,view,"MEASURING");
    const SensorSample&mean=view.measurementMean.valid?view.measurementMean:view.sensor;
    oxygenNitrogenLine(frame,1,mean,mean.valid,config);
    if(page%2U==0)setLine(frame,2,"STB:%02u/%02u R:%.3f",view.measurementStability.sampleCount,config.stability.window_samples,view.measurementStability.range);
    else setLine(frame,2,"SD:%.3f SL:%+.4f",view.measurementStability.stddev,view.measurementStability.slopePerSecond);
    const uint32_t elapsed=static_cast<uint32_t>(view.nowMs-view.operation.startedUptimeMs)/1000U;
    const uint32_t timeout=view.operation.timeoutMs/1000U;
    switch(page%4U){
        case 0:setLine(frame,3,"Elapsed:%03lu/%03lus",static_cast<unsigned long>(elapsed),static_cast<unsigned long>(timeout));break;
        case 1:setLine(frame,3,"Samples:%u",view.measurementSampleCount);break;
        case 2:if(view.sensor.valid)setLine(frame,3,"P:%04.0f ABS mbar",view.sensor.pressureMbar);else setLine(frame,3,"P:---- ABS mbar");break;
        default:if(view.sensor.valid)setLine(frame,3,"T:%+.1fC Outbox:%02u",view.sensor.temperatureCelsius,view.outboxCount);else setLine(frame,3,"T:--.-C Outbox:%02u",view.outboxCount);break;
    }
}

void renderCalibration(LcdFrame& frame,const LcdViewModel& view,const AppConfig& config,uint8_t page){
    header(frame,view,"CAL AUTO");
    if(view.state==MachineState::CalibrationPrecheck){
        static constexpr const char*checks[]={"IDLE AGE","AMBIENT","SENSOR"};
        setLine(frame,1,"Check:%s",checks[page%3U]);
        setLine(frame,2,"Raw O2:%s",sampleFresh(view.sensor,view,config)?"AVAILABLE":"--.--%");
        setLine(frame,3,"Idle:%05.1fh",view.calibrationIdleHours);
        return;
    }
    if(sampleFresh(view.sensor,view,config))setLine(frame,1,"Raw O2:%05.2f%%",view.sensor.oxygenRawPercent);
    else setLine(frame,1,"Raw O2:--.--%%");
    setLine(frame,2,"STB:%02u/%02u R:%.3f",view.calibrationStability.sampleCount,config.stability.window_samples,view.calibrationStability.range);
    switch(page%4U){
        case 0:setLine(frame,3,"Idle:%05.1fh",view.calibrationIdleHours);break;
        case 1:setLine(frame,3,"Timeout:%lus",static_cast<unsigned long>(view.operation.timeoutMs/1000U));break;
        case 2:setLine(frame,3,"SD:%.3f",view.calibrationStability.stddev);break;
        default:setLine(frame,3,"Slope:%+.4f/s",view.calibrationStability.slopePerSecond);break;
    }
}

void renderBoot(LcdFrame& frame,const LcdViewModel& view,uint8_t page){
    header(frame,view,"BOOTING");
    setLine(frame,1,"FW:%s",view.firmwareVersion);
    static constexpr const char*stages[]={"GPIO","NVS","QUEUE","TASK","SENSOR"};
    setLine(frame,2,"Init:%s",stages[page%5U]);
    setLine(frame,3,"MAC:%s",view.hardwareId);
}

void renderWifi(LcdFrame& frame,const LcdViewModel& view,uint8_t page){
    header(frame,view,"IDLE");
    setLine(frame,1,"WiFi:%s",upperSlot(view.wifiSlot));
    setLine(frame,2,"SSID:%s",view.wifiSsid[0]?view.wifiSsid:"--");
    if(page%2U==0)setLine(frame,3,"Try:%u Remain:%lus",view.wifiAttempt,static_cast<unsigned long>((view.wifiRetryMs+999U)/1000U));
    else setLine(frame,3,"RSSI:%d dBm",view.rssiDbm);
}

void renderMqtt(LcdFrame& frame,const LcdViewModel& view){
    header(frame,view,"IDLE");
    setLine(frame,1,"IP:%s",view.ipAddress);
    setLine(frame,2,"MQTT:CONNECTING");
    setLine(frame,3,"Retry:%u Remain:%02lus",view.mqttAttempt,static_cast<unsigned long>((view.mqttRetryMs+999U)/1000U));
}

void renderStream(LcdFrame& frame,const LcdViewModel& view,const AppConfig& config){
    header(frame,view,"IDLE+STREAM");
    if(sampleFresh(view.sensor,view,config))setLine(frame,1,"O2:%05.2f%% P:%04.0fmb",view.sensor.oxygenCalibratedPercent,view.sensor.pressureMbar);
    else setLine(frame,1,"O2:--.--%% P:----mb");
    setLine(frame,2,"Sent:%03u/%03u",view.operation.sentSamples,view.operation.maxSamples);
    const uint32_t elapsed=static_cast<uint32_t>(view.nowMs-view.operation.startedUptimeMs);
    const uint32_t remain=elapsed>=view.operation.timeoutMs?0U:(view.operation.timeoutMs-elapsed+999U)/1000U;
    setLine(frame,3,"Remain:%03lus Int:%lus",static_cast<unsigned long>(remain),static_cast<unsigned long>(view.operation.intervalMs/1000U));
}

void renderIdle(LcdFrame& frame,const LcdViewModel& view,const AppConfig& config,uint8_t page){
    header(frame,view,"IDLE");
    const bool fresh=sampleFresh(view.sensor,view,config);
    oxygenNitrogenLine(frame,1,view.sensor,fresh,config);
    if(view.sensorFaultLatched)setLine(frame,2,"Sensor:LOST");
    else if(!view.sensor.valid)setLine(frame,2,"Sensor:WAIT");
    else if(!fresh)setLine(frame,2,"Sensor:STALE");
    else setLine(frame,2,"Sensor:OK Age:%.1fs",static_cast<double>(static_cast<uint32_t>(view.nowMs-view.sensor.capturedUptimeMs))/1000.0);
    commonCarousel(frame,view,config,page);
}
}

LcdScreen LcdRenderer::screen(const LcdViewModel& view){
    if(view.pressureFaultLatched)return LcdScreen::PressureTrip;
    if(view.storageFaultLatched||view.sensorFaultLatched||view.state==MachineState::Error)return LcdScreen::Error;
    if(view.pressureWarningActive)return LcdScreen::PressureWarning;
    if(view.ota.phase!=OtaDisplayPhase::None||view.state==MachineState::OtaPrecheck||view.state==MachineState::OtaDownloading||view.state==MachineState::OtaVerifying||view.state==MachineState::Restarting)return LcdScreen::Ota;
    if(noticeActive(view))return LcdScreen::Notice;
    if(view.state==MachineState::MeasurementPrecheck||view.state==MachineState::MeasurementSampling||view.state==MachineState::MeasurementFinalizing)return LcdScreen::Measurement;
    if(view.state==MachineState::CalibrationPrecheck||view.state==MachineState::CalibrationSampling)return LcdScreen::Calibration;
    if(view.state==MachineState::Booting)return LcdScreen::Boot;
    if(!view.wifiConnected&&view.wifiConnecting)return LcdScreen::WifiConnecting;
    if(view.wifiConnected&&!view.mqttConnected&&view.mqttConnecting)return LcdScreen::MqttConnecting;
    if(view.operation.type==OperationType::Stream)return LcdScreen::Stream;
    return LcdScreen::Idle;
}

void LcdRenderer::render(const LcdViewModel& view,const AppConfig& config,uint8_t page,LcdFrame& frame){
    frame={};
    switch(screen(view)){
        case LcdScreen::PressureTrip:renderPressureTrip(frame,view,config,page);break;
        case LcdScreen::Error:renderError(frame,view,page);break;
        case LcdScreen::PressureWarning:renderPressureWarning(frame,view,config);break;
        case LcdScreen::Ota:renderOta(frame,view,page);break;
        case LcdScreen::Notice:renderNotice(frame,view,config);break;
        case LcdScreen::Measurement:renderMeasurement(frame,view,config,page);break;
        case LcdScreen::Calibration:renderCalibration(frame,view,config,page);break;
        case LcdScreen::Boot:renderBoot(frame,view,page);break;
        case LcdScreen::WifiConnecting:renderWifi(frame,view,page);break;
        case LcdScreen::MqttConnecting:renderMqtt(frame,view);break;
        case LcdScreen::Stream:renderStream(frame,view,config);break;
        case LcdScreen::Idle:renderIdle(frame,view,config,page);break;
    }
}
