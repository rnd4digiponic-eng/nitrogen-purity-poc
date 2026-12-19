#include "drivers/lcd_boot_probe.h"
#include <cassert>
#include <cstdio>

int main(){
    unsigned probes=0;unsigned waits=0;
    bool found=lcdboot::detect([&](){++probes;return true;},[&](){++waits;});
    assert(found&&probes==1&&waits==0);

    probes=0;waits=0;
    found=lcdboot::detect([&](){return ++probes==2;},[&](){++waits;});
    assert(found&&probes==2&&waits==1);

    probes=0;waits=0;
    found=lcdboot::detect([&](){++probes;return false;},[&](){++waits;});
    assert(!found&&probes==3&&waits==2);

    std::puts("lcd_boot_probe: first/second/absent scenarios passed");
    return 0;
}
