#include "drivers/lcd_debug.h"
#include "board_config.h"
#include <Arduino.h>
#include <Wire.h>
#include <cstring>
#include <cstdio>

namespace {
bool probe(uint8_t address) {
    Wire.beginTransmission(address);
    return Wire.endTransmission() == 0;
}
}

void LcdDebug::begin() {
    Wire.begin(board::PIN_LCD_SDA, board::PIN_LCD_SCL);
    address_ = 0;
    available_ = false;
    std::memset(previous_, 0, sizeof(previous_));
}

bool LcdDebug::detect() {
    address_ = probe(board::LCD_ADDRESS_PRIMARY) ? board::LCD_ADDRESS_PRIMARY :
               (probe(board::LCD_ADDRESS_SECONDARY) ? board::LCD_ADDRESS_SECONDARY : 0);
    return address_ != 0;
}

void LcdDebug::initialize() {
    if (address_ == 0) return;
    send(0x33, false); send(0x32, false); send(0x28, false); send(0x0C, false); send(0x06, false); send(0x01, false);
    createTildeGlyph();
    available_ = true;
    clear();
}

void LcdDebug::createTildeGlyph() {
    // HD44780 ROM A00 renders ASCII 0x7E as a right arrow. Keep the renderer
    // portable and provide the Role Project W~/M~ marker through CGRAM slot 0.
    static constexpr uint8_t glyph[8] = {
        0b00000,
        0b00000,
        0b01000,
        0b10101,
        0b00010,
        0b00000,
        0b00000,
        0b00000
    };
    send(static_cast<uint8_t>(0x40U | (TILDE_GLYPH_SLOT << 3U)), false);
    for (uint8_t row : glyph) send(row, true);
    send(0x80, false);
}

uint8_t LcdDebug::displayCode(char value) {
    return value == '~' ? TILDE_GLYPH_SLOT : static_cast<uint8_t>(value);
}

void LcdDebug::pulse(uint8_t value) {
    Wire.beginTransmission(address_); Wire.write(value | 0x04); Wire.endTransmission();
    delayMicroseconds(1);
    Wire.beginTransmission(address_); Wire.write(value & static_cast<uint8_t>(~0x04)); Wire.endTransmission();
    delayMicroseconds(50);
}

void LcdDebug::send(uint8_t value, bool dataMode) {
    const uint8_t mode = dataMode ? 0x01 : 0x00;
    const uint8_t high = (value & 0xF0) | backlight_ | mode;
    const uint8_t low = static_cast<uint8_t>((value << 4) & 0xF0) | backlight_ | mode;
    pulse(high); pulse(low);
    // Clear display (0x01) and return home (0x02) are the only long HD44780
    // commands. The backpack does not expose the busy flag, so wait for the
    // datasheet worst case before sending CGRAM/DDRAM data.
    if (!dataMode && (value == 0x01U || value == 0x02U)) delayMicroseconds(2000);
}

void LcdDebug::renderLine(uint8_t row, const char* text) {
    if (!available_ || row > 3 || text == nullptr) return;
    char line[21];
    std::snprintf(line, sizeof(line), "%-20.20s", text);
    if (std::strncmp(previous_[row], line, 20) == 0) return;
    static constexpr uint8_t offsets[4] = {0x00, 0x40, 0x14, 0x54};
    send(0x80 | offsets[row], false);
    for (uint8_t index = 0; index < 20; ++index) send(displayCode(line[index]), true);
    std::memcpy(previous_[row], line, sizeof(line));
}

void LcdDebug::clear() {
    if (!available_) return;
    send(0x01, false);
    std::memset(previous_, 0, sizeof(previous_));
}
