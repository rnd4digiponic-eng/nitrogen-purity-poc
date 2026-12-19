# Protocol tests

Contract JSON lint dan katalog dijalankan oleh `simulator/test/contracts.test.js`. Test target ESP32 memverifikasi parser command, time validity, dedup replay, dan payload 4096 byte pada integration/HIL karena ArduinoJson, NVS, dan MQTT transport memerlukan framework ESP32.
