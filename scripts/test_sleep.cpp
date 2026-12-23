#include <atomic>
#include <cassert>
#include <initializer_list>
#include "../firmware/main/idle_power.hpp"

using gpio_num_t=int;
constexpr int BSP_LCD_BACKLIGHT=5, BSP_AUDIO_PA=9, BSP_TOUCH_RST=1, BSP_TOUCH_INT=4;
constexpr int ESP_RST_DEEPSLEEP=1, ESP_SLEEP_WAKEUP_TIMER=2, ESP_OK=0;
#define RTC_DATA_ATTR
unsigned clockMs=0, brightness=60, sleepMs=0;
int cause=0;
bool locked=false, activeTouch=false, asleep=false, suspended=false;
bool busy=false,held=false,inLive=false,liveArmed=false,timingHold=false;
std::atomic<bool> wifiLive{true};
enum class Action {None, Call};
enum class Page {Voice, Phone, Settings, Debug};
Action action=Action::None;
Page page=Page::Voice;
unsigned now(){return clockMs;}
int esp_reset_reason(){return cause?ESP_RST_DEEPSLEEP:0;}
int esp_sleep_get_wakeup_cause(){return cause;}
void bsp_display_brightness_set(unsigned value){brightness=value;}
void bsp_display_backlight_off(){brightness=0;}
bool bsp_display_lock(int){assert(!locked);return locked=true;}
void bsp_display_unlock(){locked=false;}
bool bsp_touch_get_handle(){return true;}
int gpio_get_level(int pin){assert(pin==BSP_TOUCH_INT);return !activeTouch;}
void rtc_gpio_hold_dis(int){}
void rtc_gpio_deinit(int){}
void rtc_gpio_init(int){}
void rtc_gpio_set_level(int pin,int level){assert(level==(pin==BSP_TOUCH_RST));}
constexpr int RTC_GPIO_MODE_OUTPUT_ONLY=1;
void rtc_gpio_set_direction(int,int){}
void rtc_gpio_hold_en(int){}
void rtc_gpio_pullup_en(int){}
void rtc_gpio_pulldown_dis(int){}
int esp_sleep_enable_timer_wakeup(uint64_t us){sleepMs=us/1000;return ESP_OK;}
int esp_sleep_enable_ext0_wakeup(int pin,int level){assert(pin==4&&!level);return ESP_OK;}
void esp_deep_sleep_start(){assert(locked&&suspended&&!brightness);asleep=true;}
struct Inbox {
    enum Phase {Idle,Fetching};
    std::atomic<Phase> phase{Idle};
    unsigned next=0, polls=1;
    bool ack=false;
    int result=0;
} inbox;
namespace net {
    unsigned count(){return 1;}
    bool canSleep(){return true;}
    bool ready(){return true;}
    void suspend(){suspended=true;}
}
bool useGateway(){return wifiLive;}
#include "../firmware/main/power.inc"
#include "../firmware/main/sleep.inc"

int main(){
    restorePower();
    assert(!consumeWakePress&&!backgroundPoll&&!suppressFirstPress);
    clockMs=idle_power::idleMs;
    inbox.next=now()+25000;
    activeTouch=true;
    sleepIfIdle();
    assert(!asleep&&!locked);
    activeTouch=false;
    inbox.phase=Inbox::Fetching;
    sleepIfIdle();
    assert(!asleep&&!locked);
    inbox.phase=Inbox::Idle;
    sleepIfIdle();
    assert(asleep&&sleepMs==17000);
    locked=asleep=suspended=false;
    cause=ESP_SLEEP_WAKEUP_TIMER;
    clockMs=7500;
    restorePower();
    inbox.polls=0;
    sleepIfIdle();
    assert(backgroundPoll&&!brightness&&!asleep);
    inbox.polls=1;
    sleepIfIdle();
    assert(asleep&&sleepMs==37500);
    locked=asleep=suspended=false;
    restorePower();
    wakeDisplay();
    assert(!backgroundPoll&&brightness==60&&lastActivity==now());
    sleepIfIdle();
    assert(!asleep);
    cause=3; // GPIO wake
    restorePower();
    assert(!backgroundPoll&&suppressFirstPress&&wakeSource==2);
}
