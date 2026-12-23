#pragma once
#include <cstdint>
namespace net {
bool init();
void startStation();
bool canSleep();
void suspend();
bool challenge(const char *ssid,uint8_t *proof,bool keep);
bool known(const char *ssid);
unsigned count();
bool provision(const uint8_t *sealed);
bool pair(const char *token);
bool configured();
const char *token();
const char *host();
bool ready();
bool joined();
int saved_state();
void poll();
bool network_name(char *name,unsigned len);
const char *state();
bool start_setup(char *panel, unsigned len);
bool has_update();
void stop_setup();
int turn(int16_t *audio,unsigned samples,unsigned capacity);
}
