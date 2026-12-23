// Only the voice task enters sleep. LVGL owns touch callbacks. Take the
// display lock for the final check so a new gesture cannot race the cutoff.
RTC_DATA_ATTR static bool resumeLive=true;
std::atomic<unsigned> lastActivity{0};
std::atomic<bool> backgroundPoll{false};
static bool consumeWakePress=false,suppressFirstPress=false;
static unsigned wakeSource=0;

void wakeDisplay(){
    lastActivity=now();
    if(backgroundPoll.exchange(false))bsp_display_brightness_set(60);
}
void restorePower(){
    if(esp_reset_reason()!=ESP_RST_DEEPSLEEP)return;
    const auto cause=esp_sleep_get_wakeup_cause();
    wakeSource=cause==ESP_SLEEP_WAKEUP_TIMER?1:2;
    wifiLive=resumeLive;
    backgroundPoll=wakeSource==1;
    suppressFirstPress=wakeSource==2;
    for(auto pin:{BSP_LCD_BACKLIGHT,BSP_AUDIO_PA,BSP_TOUCH_RST}){
        rtc_gpio_hold_dis(pin);
        rtc_gpio_deinit(pin);
    }
    rtc_gpio_deinit(BSP_TOUCH_INT);
}
// Keep touch out of reset. The panel backlight and speaker amp are active high.
void holdPad(gpio_num_t pin,unsigned level){
    rtc_gpio_init(pin);
    rtc_gpio_set_level(pin,level);
    rtc_gpio_set_direction(pin,RTC_GPIO_MODE_OUTPUT_ONLY);
    rtc_gpio_hold_en(pin);
}
