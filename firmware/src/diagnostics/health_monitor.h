#pragma once
class HealthMonitor { public: void begin(); void loop(); private: unsigned long lastLogMs_=0; };
