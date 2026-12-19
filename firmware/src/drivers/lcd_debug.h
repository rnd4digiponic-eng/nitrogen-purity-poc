#pragma once
#include <stdint.h>

class LcdDebug {
public:
    void begin();
    bool detect();
    void initialize();
    bool available() const { return available_; }
    void renderLine(uint8_t row, const char* text);
    void clear();
private:
    static constexpr uint8_t TILDE_GLYPH_SLOT = 0;
    void send(uint8_t value, bool dataMode);
    void pulse(uint8_t value);
    void createTildeGlyph();
    static uint8_t displayCode(char value);
    uint8_t address_ = 0;
    uint8_t backlight_ = 0x08;
    bool available_ = false;
    char previous_[4][21]{};
};
