#include "tasks/sensor_task.h"
#include "app/app_context.h"
#include "task_config.h"
#include "drivers/luminox_uart.h"
#include "board_config.h"
#include <Arduino.h>

namespace {
HardwareSerial luminoxSerial(board::LUMINOX_UART_PORT);
LuminoxUart sensor(luminoxSerial);
void task(void*){sensor.begin();for(;;){SensorSample sample{};SensorSafetySignal safety{};const auto status=sensor.poll(sample,millis(),safety);if(status==LuminoxParseStatus::Valid){xQueueSend(app.sensorSampleQueue,&sample,0);}else if(status!=LuminoxParseStatus::Incomplete){xQueueSend(app.sensorSafetyQueue,&safety,0);}vTaskDelay(pdMS_TO_TICKS(5));}}
}
bool startSensorTask(){TaskHandle_t handle=nullptr;return xTaskCreatePinnedToCore(task,"SensorTask",taskcfg::SENSOR_STACK,nullptr,taskcfg::SENSOR_PRIORITY,&handle,taskcfg::SENSOR_CORE)==pdPASS;}
