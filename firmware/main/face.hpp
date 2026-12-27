#pragma once
#include <cstdint>
namespace minute {
enum class Mood { Idle, Listen, Think, Speak, Error };
struct Frame {
    Mood mood;
    unsigned ms;     // elapsed animation clock
    int level;       // 0..100 audio envelope
    int progress;    // 0..100 recording time
    bool joined=false, stalled=false, sound=false, speech=false, micOpen=false;
};
void draw(uint16_t *pixels, Frame f);
}
