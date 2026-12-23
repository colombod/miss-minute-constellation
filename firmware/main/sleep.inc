#if !defined(MINUTE_DSP_AB) && !defined(MINUTE_ACOUSTIC_LAB) && !defined(MINUTE_GATE_D)
uint32_t napDuration(){
    const bool pending=inbox.phase.load()!=Inbox::Idle;
    return idle_power::nap({now(),lastActivity.load(),inbox.next,net::count(),
        backgroundPoll.load(),busy||held||inLive||liveArmed||timingHold||
            action!=Action::None||page==Page::Phone||!net::canSleep(),
        pending,inbox.ack,useGateway(),net::ready(),inbox.polls!=0,
        !pending&&inbox.result==-2});
}
void sleepIfIdle(){
    if(!backgroundPoll&&uint32_t(now()-lastActivity.load())<idle_power::idleMs)return;
    if(!bsp_display_lock(20))return;
    if(!busy&&!held&&uint32_t(now()-lastActivity.load())>=idle_power::idleMs&&
       (page==Page::Settings||page==Page::Debug))page=Page::Voice;
    const uint32_t ms=napDuration();
    if(!ms||!gpio_get_level(BSP_TOUCH_INT)||!bsp_touch_get_handle()||
       esp_sleep_enable_timer_wakeup(uint64_t(ms)*1000)!=ESP_OK||
       esp_sleep_enable_ext0_wakeup(BSP_TOUCH_INT,0)!=ESP_OK){
        bsp_display_unlock();
        return;
    }
    resumeLive=wifiLive.load();
    bsp_display_backlight_off();
    net::suspend();
    holdPad(BSP_AUDIO_PA,0);
    holdPad(BSP_LCD_BACKLIGHT,0);
    holdPad(BSP_TOUCH_RST,1);
    rtc_gpio_pullup_en(BSP_TOUCH_INT);
    rtc_gpio_pulldown_dis(BSP_TOUCH_INT);
    esp_deep_sleep_start();
}
#endif
