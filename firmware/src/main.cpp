#include <Arduino.h>
#include "app/app_context.h"
#include "board_config.h"
#include "tasks/sensor_task.h"
#include "tasks/network_task.h"
#include "tasks/control_task.h"
#include "tasks/application_task.h"
#include "tasks/buzzer_task.h"
#include "tasks/lcd_debug_task.h"
#include "diagnostics/health_monitor.h"
#include "diagnostics/structured_log.h"

namespace { HealthMonitor health; }

void setup(){
    pinMode(board::PIN_SOLENOID,OUTPUT);digitalWrite(board::PIN_SOLENOID,LOW);
    pinMode(board::PIN_BUZZER,OUTPUT);digitalWrite(board::PIN_BUZZER,LOW);
    Serial.begin(115200);
    if(!app.begin()){digitalWrite(board::PIN_SOLENOID,LOW);StructuredLog::error("boot","INITIALIZATION_FAILED");return;}
    const bool tasksOk=startBuzzerTask()&&startControlTask()&&startSensorTask()&&startApplicationTask()&&startNetworkTask()&&startLcdDebugTask();
    if(!tasksOk){app.solenoid.close();StructuredLog::error("boot","TASK_CREATE_FAILED");return;}
    BuzzerRequest request{BuzzerPattern::Boot,20};xQueueSend(app.buzzerQueue,&request,0);
    health.begin();app.markSystemReady();StructuredLog::info("boot",nullptr,app.hardwareId);
}

void loop(){health.loop();vTaskDelay(pdMS_TO_TICKS(1000));}
