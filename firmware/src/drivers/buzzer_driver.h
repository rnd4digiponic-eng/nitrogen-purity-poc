#pragma once

class BuzzerDriver {
public:
    void begin();
    void set(bool on);
    void off() { set(false); }
};
