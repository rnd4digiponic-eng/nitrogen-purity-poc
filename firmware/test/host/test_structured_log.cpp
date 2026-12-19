#include "diagnostics/structured_log.h"
#include <Arduino.h>

SerialStub Serial;

int main(){
    StructuredLog::info("boot",nullptr,"device");
    StructuredLog::warning("lcd","LCD_NOT_DETECTED");
    StructuredLog::error("boot","INITIALIZATION_FAILED");
    return 0;
}
