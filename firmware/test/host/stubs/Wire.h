#pragma once
#include <stddef.h>
#include <stdint.h>

class TwoWire {
public:
    bool begin(int sda,int scl,uint32_t frequency=0){
        lastSda=sda;lastScl=scl;lastFrequency=frequency;return true;
    }
    void beginTransmission(uint8_t address){currentAddress=address;++transmissionCount;}
    size_t write(uint8_t value){
        if(writeCount<sizeof(writtenValues))writtenValues[writeCount]=value;
        ++writeCount;return 1;
    }
    uint8_t endTransmission(){return acknowledgements[currentAddress]?0:2;}
    void reset(){
        for(bool&ack:acknowledgements)ack=false;
        currentAddress=0;transmissionCount=0;writeCount=0;
        for(uint8_t&value:writtenValues)value=0;
        lastSda=-1;lastScl=-1;lastFrequency=0;
    }
    void setAcknowledgement(uint8_t address,bool acknowledged){acknowledgements[address]=acknowledged;}

    bool acknowledgements[128]{};
    uint8_t currentAddress=0;
    unsigned transmissionCount=0;
    unsigned writeCount=0;
    uint8_t writtenValues[2048]{};
    int lastSda=-1;
    int lastScl=-1;
    uint32_t lastFrequency=0;
};

extern TwoWire Wire;
