#pragma once

class SolenoidDriver {
public:
    void begin();
    bool open();
    void close();
    bool isOpen() const { return open_; }
private:
    volatile bool open_ = false;
};
