#include "drivers/lcd_debug.h"
#include "board_config.h"
#include <Arduino.h>
#include <Wire.h>
#include <cassert>
#include <cstdio>

TwoWire Wire;

int main(){
    LcdDebug primary;
    Wire.reset();
    Wire.setAcknowledgement(board::LCD_ADDRESS_PRIMARY,true);
    primary.begin();
    assert(!primary.available());
    assert(Wire.lastSda==board::PIN_LCD_SDA&&Wire.lastScl==board::PIN_LCD_SCL);
    assert(primary.detect());
    assert(Wire.transmissionCount==1);
    arduinoLongDelayCalls=0;
    arduinoDelayMicrosecondsTotal=0;
    primary.initialize();
    assert(primary.available());
    assert(Wire.writeCount>0);
    assert(arduinoLongDelayCalls==2);
    assert(arduinoDelayMicrosecondsTotal>=4000U);
    const unsigned beforeTilde=Wire.writeCount;
    primary.renderLine(0,"IDLE         W~ M~");
    unsigned customGlyphWrites=0;
    for(unsigned index=beforeTilde;index+3<Wire.writeCount;++index){
        if(Wire.writtenValues[index]==0x0D&&Wire.writtenValues[index+1]==0x09&&
           Wire.writtenValues[index+2]==0x0D&&Wire.writtenValues[index+3]==0x09){
            ++customGlyphWrites;
        }
    }
    assert(customGlyphWrites==2);

    LcdDebug secondary;
    Wire.reset();
    Wire.setAcknowledgement(board::LCD_ADDRESS_SECONDARY,true);
    secondary.begin();
    assert(secondary.detect());
    assert(Wire.transmissionCount==2);

    LcdDebug absent;
    Wire.reset();
    absent.begin();
    assert(!absent.detect());
    assert(!absent.available());
    assert(Wire.transmissionCount==2);

    std::puts("lcd_debug: detection, long-command timing and tilde glyph passed");
    return 0;
}
