#include "tasks/buzzer_task.h"
#include "app/app_context.h"
#include "control/buzzer_sequencer.h"
#include "task_config.h"
#include <Arduino.h>
#include <atomic>

namespace {
std::atomic<uint32_t> commandValidPreemptions{0};
std::atomic<uint32_t> commandValidDebounces{0};
std::atomic<uint32_t> pendingQueueFull{0};

void task(void*) {
    BuzzerSequencer sequencer;
    sequencer.reset(millis());
    app.buzzer.off();
    bool drivenOn = false;
    uint32_t appliedConfigGeneration = 0;
    TickType_t lastWake = xTaskGetTickCount();

    for (;;) {
        const uint32_t now = millis();
        const uint32_t configGeneration = app.configGeneration();
        if (configGeneration != appliedConfigGeneration) {
            AppConfig config{};
            if (app.copyConfig(config)) {
                sequencer.setEnabled(config.buzzer_enabled, now);
                appliedConfigGeneration = configGeneration;
            }
        }

        BuzzerRequest incoming{};
        while (xQueueReceive(app.buzzerQueue, &incoming, 0) == pdTRUE) {
            // Pattern priority is canonical per Role Project V2.4. The value
            // supplied by a producer cannot accidentally weaken arbitration.
            const bool activeBefore=sequencer.active();
            const BuzzerPattern patternBefore=sequencer.activePattern();
            const auto result=sequencer.submit(incoming.pattern, now);
            if(result==BuzzerSequencer::SubmitResult::Preempted&&activeBefore&&
               patternBefore==BuzzerPattern::CommandValid)
                commandValidPreemptions.fetch_add(1,std::memory_order_relaxed);
            else if(result==BuzzerSequencer::SubmitResult::Debounced)
                commandValidDebounces.fetch_add(1,std::memory_order_relaxed);
            else if(result==BuzzerSequencer::SubmitResult::QueueFull)
                pendingQueueFull.fetch_add(1,std::memory_order_relaxed);
        }

        sequencer.tick(now);
        const bool requestedOn = sequencer.outputOn();
        if (requestedOn != drivenOn) {
            app.buzzer.set(requestedOn);
            drivenOn = requestedOn;
        }

        vTaskDelayUntil(&lastWake, pdMS_TO_TICKS(10));
    }
}
}

uint32_t commandValidPreemptionCount(){return commandValidPreemptions.load(std::memory_order_relaxed);}
uint32_t commandValidDebounceCount(){return commandValidDebounces.load(std::memory_order_relaxed);}
uint32_t buzzerPendingQueueFullCount(){return pendingQueueFull.load(std::memory_order_relaxed);}

bool startBuzzerTask() {
    TaskHandle_t handle = nullptr;
    return xTaskCreatePinnedToCore(task, "BuzzerTask", taskcfg::BUZZER_STACK, nullptr,
                                  taskcfg::BUZZER_PRIORITY, &handle,
                                  taskcfg::BUZZER_CORE) == pdPASS;
}
