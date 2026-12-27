#include "bsp/esp-bsp.h"
#include "bsp/board.h"
#include "bsp_board_extra.h"
#include "driver/usb_serial_jtag.h"
#include "esp_heap_caps.h"
#include "freertos/idf_additions.h"
#include "esp_app_desc.h"
#include "esp_log.h"
#include "esp_random.h"
#include "esp_rom_crc.h"
#include "esp_timer.h"
#include "esp_sleep.h"
#include "esp_system.h"
#include "driver/rtc_io.h"
#include "idle_power.hpp"
#include "face.hpp"
#include "network.hpp"
#include "gateway.hpp"
#include "duplex.hpp"
#include "esp_afe_sr_models.h"
#include "esp_vadn_models.h"
#include "model_path.h"
extern const unsigned char minuteVad[] asm("_binary_minute_vad_bin_start");
#include <new>
#include <memory>
#include "scope_trace.hpp"
#include "nvs.h"
#include <cmath>
#include <ctime>
#include "roster.hpp"
#include <algorithm>
#include <atomic>
#include <cstdio>
#include <cstring>

#ifdef MINUTE_RESPONSE_SCOPE
#include "reply_scope.hpp"
extern "C" void begin_session();
extern "C" uint8_t observe_frame(const int16_t*,uint64_t);
#endif
#ifdef MINUTE_FROZEN_DUPLEX
#ifndef MINUTE_DSP_AB
#error Frozen duplex currently requires the local DSP recorder
#endif
extern "C" void begin_session();
extern "C" uint8_t observe_frame(const int16_t*,uint64_t);
#endif
namespace {
using minute::Mood;
constexpr unsigned rate=24000, max_record=12*rate, max_reply=24*rate;
constexpr int block=480;
std::atomic<Mood> mood{Mood::Idle};
std::atomic<int> level{0}, progress{0};
std::atomic<bool> held{false}, busy{false};

TaskHandle_t worker;
lv_obj_t *canvas,*panel,*qr,*stepTitle,*stepHelp,*rows[6];
std::atomic<int> setupStep{0};
enum class Page { Voice, Settings, Phone, Debug };
enum class Action { None, Talk, Incoming, Answer, Measure, Phone, Close, Test, Check, Quieter, Louder };
std::atomic<Page> page{Page::Voice};
std::atomic<Action> action{Action::None};
std::atomic<bool> interrupt{false},inLive{false},endLive{false};
std::atomic<unsigned> repeatAt{0},micTick{0},micSound{0},micVoice{0};
std::atomic<bool> micSlow{false};
std::atomic<const char*> gatewayState{"Voice idle"};
std::atomic<bool> liveArmed{false},wifiLive{true};
#ifndef MINUTE_AUTO_LIVE
#define MINUTE_AUTO_LIVE 0
#endif
std::atomic<bool> autoMic{MINUTE_AUTO_LIVE!=0};
Roster roster;
std::atomic<unsigned> touches{0};
bool useGateway(){return wifiLive && net::configured() && net::token() && !liveArmed;}
char instructions[180];
std::atomic<int> volume{80};
void toggleAutoLive(){
    nvs_handle_t config;
    if(nvs_open("minute",NVS_READWRITE,&config)!=ESP_OK)return;
    const bool enabled=!autoMic.load();
    if(nvs_set_u8(config,"auto_live",enabled)==ESP_OK&&nvs_commit(config)==ESP_OK)autoMic=enabled;
    nvs_close(config);
}
void load_settings(){
    nvs_handle_t config;
    if(nvs_open("minute",NVS_READONLY,&config)!=ESP_OK)return;
    uint8_t value=0;
    if(nvs_get_u8(config,"auto_live",&value)==ESP_OK)autoMic=value==1;
    if(nvs_get_u8(config,"volume",&value)==ESP_OK && value>=5 && value<=100)volume=value;
    nvs_close(config);
}
bool adjust_volume(int delta){
    const int old=volume.load(), next=std::clamp(old+delta,5,100);
    if(old==next)return true;
    if(bsp_extra_codec_volume_set(next,nullptr)!=ESP_OK)return false;
    nvs_handle_t config;
    if(nvs_open("minute",NVS_READWRITE,&config)==ESP_OK){
        bool saved=nvs_set_u8(config,"volume",next)==ESP_OK && nvs_commit(config)==ESP_OK;
        nvs_close(config);
        if(saved){volume=next;return true;}
    }
    bsp_extra_codec_volume_set(old,nullptr);
    return false;
}
std::atomic<const char*> lastEnd{"No call yet"};
std::atomic<bool> timingHold{false};
unsigned setupStart;
void trigger(Action next){
    if(busy.exchange(true))return;
    action=next;
    xTaskNotifyGive(worker);
}
uint16_t *pixels;
int16_t *pcm;
unsigned boot;
unsigned now(){return unsigned(esp_timer_get_time()/1000);}
#include "power.inc"
void show(Mood m,const char *s=nullptr){
    if(m==Mood::Error && s)gatewayState=s;
    mood=m;level=0;progress=0;
}
void redraw(lv_timer_t*timer){
    // A short wake gesture may already have ended before LVGL starts.
    if(timer&&suppressFirstPress&&now()>1500)suppressFirstPress=false;
    if(timer&&backgroundPoll)return;
    Page mode=page.load();
    static int displayed=0;
    if(mode==Page::Phone){
        int next=setupStep.load();
        if(next==displayed)return;
        displayed=next;
        for(auto *w:rows)lv_obj_add_flag(w,LV_OBJ_FLAG_HIDDEN);
        lv_obj_add_flag(panel,LV_OBJ_FLAG_HIDDEN);
        for(auto *w:{qr,stepTitle,stepHelp})lv_obj_remove_flag(w,LV_OBJ_FLAG_HIDDEN);
        std::fill(pixels,pixels+360*360,uint16_t(0x1881));
        lv_obj_invalidate(canvas);
        char data[100],help[100];
        bool join=next==1;
        if(join){
            snprintf(data,sizeof(data),"WIFI:T:WPA;S:Miss-Minute;P:%.12s;;",instructions);
            snprintf(help,sizeof(help),"%.12s\nTap for step 2",instructions);
        }else{
            strcpy(data,"http://192.168.4.1/");
            strcpy(help,"192.168.4.1\nTap to close");
        }
        lv_label_set_text(stepTitle,join?"1  Join Miss-Minute":"2  Open setup");
        lv_label_set_text(stepHelp,help);
        lv_qrcode_update(qr,data,strlen(data));
        return;
    }
    displayed=0;
    for(auto *w:{qr,stepTitle,stepHelp})lv_obj_add_flag(w,LV_OBJ_FLAG_HIDDEN);
    auto set=[](lv_obj_t *w,const char *text){
        if(strcmp(text,lv_label_get_text(w)))lv_label_set_text(w,text);
    };
    if(mode==Page::Settings||mode==Page::Debug){
        std::fill(pixels,pixels+360*360,uint16_t(0x2081));
        for(auto *w:rows)lv_obj_remove_flag(w,LV_OBJ_FLAG_HIDDEN);
        if(mode==Page::Settings){
            lv_obj_add_flag(panel,LV_OBJ_FLAG_HIDDEN);
            set(rows[0],liveArmed?"USB LIVE":!net::configured()?"SETTINGS":wifiLive?"WI-FI LIVE":"PUSH TO TALK");
            char vol[32];
            snprintf(vol,sizeof(vol),"-    Volume %d    +",volume.load());
            set(rows[1],vol);set(rows[2],autoMic?"Speaker    Auto Live ON":"Speaker    Auto Live OFF");set(rows[3],"Phone setup");
            set(rows[4],"Debug");
        }else{
            for(int i=1;i<=3;++i)lv_obj_add_flag(rows[i],LV_OBJ_FLAG_HIDDEN);
            lv_obj_remove_flag(panel,LV_OBJ_FLAG_HIDDEN);
            char name[40]="",info[230],heading[36];
            snprintf(heading,sizeof(heading),"DEBUG   v%.12s",esp_app_get_description()->version);
            set(rows[0],heading);
            if(net::joined())net::network_name(name,sizeof(name));
            const char *clock=net::ready()?"Clock synced":net::joined()?"Syncing clock":"Clock pending";
            char summary[42];
            if(net::ready()&&useGateway()&&roster.describe(summary,sizeof(summary),time(nullptr)))clock=summary;
            snprintf(info,sizeof(info),"%s\n%s\n%u saved   /   %s\n%s\n%s",net::state(),
                *name?name:"-",net::count(),net::token()?"Paired":"Unpaired",clock,
                liveArmed?"USB live":busy?gatewayState.load():lastEnd.load());
            set(panel,info);
            set(rows[4],busy?"Testing...":"Test Vercel");
        }
        set(rows[5],"Back");
        lv_obj_invalidate(canvas);
        return;
    }
    for(auto *w:rows)lv_obj_add_flag(w,LV_OBJ_FLAG_HIDDEN);
    lv_obj_add_flag(panel,LV_OBJ_FLAG_HIDDEN);
    const unsigned repeat=repeatAt.load();
    if(inLive&&repeat&&now()-repeat<2500&&mood.load()==Mood::Listen){
        set(rows[4],"Please repeat");
        lv_obj_remove_flag(rows[4],LV_OBJ_FLAG_HIDDEN);
    }
    const unsigned at=now();
    auto recent=[at](unsigned t,unsigned ms){return t&&int32_t(at-t)<int32_t(ms);};
    minute::draw(pixels,{mood.load(),at,level.load(),progress.load(),net::joined(),
        inLive&&useGateway()&&(micSlow||!recent(micTick,500)),recent(micSound,300),recent(micVoice,180),inLive.load()});
    lv_obj_invalidate(canvas);
}
void touch(lv_event_t *e){
    auto code=lv_event_get_code(e);
    if(code!=LV_EVENT_PRESSED && code!=LV_EVENT_PRESSING && code!=LV_EVENT_RELEASED && code!=LV_EVENT_PRESS_LOST)return;
    bool dark=backgroundPoll.load();
    wakeDisplay();
    if(code==LV_EVENT_PRESSED){
        consumeWakePress=dark||suppressFirstPress;
        suppressFirstPress=false;
    }
    if(consumeWakePress){
        if(code==LV_EVENT_RELEASED||code==LV_EVENT_PRESS_LOST)consumeWakePress=false;
        return;
    }
    static lv_point_t first;
    static unsigned when;
    static bool tracking=false;
    lv_point_t pt={};
    auto input=lv_indev_active();
    if(input)lv_indev_get_point(input,&pt);
    if(code==LV_EVENT_RELEASED||code==LV_EVENT_PRESS_LOST){
        held=false;tracking=false;
        return;
    }
    if(code==LV_EVENT_PRESSED){
        ++touches;
        if(inLive){
            tracking=false;
            if(mood.load()==Mood::Speak)interrupt=true;
            else endLive=true;
            return;
        }
        if(mood.load()==Mood::Speak){interrupt=true;tracking=true;first=pt;when=now();return;}
        if(busy)return;
        if(page==Page::Phone){if(setupStep==1)setupStep=2;else trigger(Action::Close);return;}
        if(page==Page::Debug){
            if(pt.y>=280)page=Page::Settings;
            else if(pt.y>=230)trigger(Action::Check);
            return;
        }
        if(page==Page::Settings){
            if(pt.y<80){
                if(!liveArmed&&net::configured()&&net::token())wifiLive=!wifiLive.load();
            }else if(pt.y<130)trigger(pt.x<180?Action::Quieter:Action::Louder);
            else if(pt.y<180){
                if(pt.x<160)trigger(Action::Test);
                else toggleAutoLive();
            }
            else if(pt.y<230)trigger(Action::Phone);
            else if(pt.y<280)page=Page::Debug;
            else page=Page::Voice;
            return;
        }
        tracking=true;first=pt;when=now();
    }
    if(!tracking||busy)return;
    if(std::abs(pt.x-first.x)>48 || std::abs(pt.y-first.y)>48){
        tracking=false;page=Page::Settings;return;
    }
    if(now()-when>=(timingHold?1200u:320u)){
        tracking=false;held=true;trigger(timingHold?Action::Measure:Action::Talk);
    }
}
int envelope(int16_t *buf,int n,int scale=34){
    int sum=0;
    for(int i=0;i<n;++i)sum+=std::abs(int(buf[i]));
    return std::min(100,(sum/n)/scale);
}
bool sendBytes(const void *src,size_t bytes){
    const auto *p=static_cast<const uint8_t*>(src);
    while(bytes){
        const int n=usb_serial_jtag_write_bytes(p,std::min(bytes,size_t(4096)),pdMS_TO_TICKS(700));
        if(n<=0)return false;
        p+=n;bytes-=n;
    }
    return true;
}
bool message(const char *fmt,unsigned a=0,unsigned b=0,unsigned c=0){
    char line[96];
    const int len=snprintf(line,sizeof(line),fmt,a,b,c);
    return len>0 && len<int(sizeof(line)) && sendBytes(line,len);
}
bool readExact(void *dest,unsigned len,unsigned timeout){
    auto p=static_cast<uint8_t*>(dest);
    unsigned start=now();
    while(len && now()-start<timeout){
        int n=usb_serial_jtag_read_bytes(p,len,pdMS_TO_TICKS(25));
        if(n<0)return false;
        len-=n;p+=n;
    }
    return len==0;
}
bool line(char *buf,unsigned capacity,unsigned timeout){
    unsigned n=0, start=now();
    while(n+1<capacity && now()-start<timeout){
        char c;
        if(!readExact(&c,1,30))continue;
        if(c=='\n'){buf[n]=0;return true;}
        if(c!='\r')buf[n++]=c;
    }
    return false;
}
unsigned crc(unsigned bytes){
    return esp_rom_crc32_le(0,reinterpret_cast<uint8_t*>(pcm),bytes);
}
int exchange(unsigned samples){
    unsigned id=esp_random(), echoed=0, bytes=2*samples, expected=0;
    char cmd[96];
    if(samples){
        if(!message("MMA1 REC %08x %u %08x\n",id,bytes,crc(bytes)))return 0;
        if(!line(cmd,sizeof(cmd),3000) || sscanf(cmd,"GET %x",&echoed)!=1 || echoed!=id)return 0;
        if(!sendBytes(pcm,bytes))return 0;
    }else if(!message("MMA1 TEST %08x\n",id))return 0;
    if(!line(cmd,sizeof(cmd),48000))return 0;
    if(!strncmp(cmd,"FAIL ",5))return -2;
    if(sscanf(cmd,"PLAY %x %u %x",&echoed,&bytes,&expected)!=3 ||
       echoed!=id || bytes==0 || bytes>max_reply*2 || bytes%2)return 0;
    for(unsigned offset=0;offset<bytes;offset+=4096){
        unsigned n=std::min(4096u,bytes-offset);
        if(!message("MMA1 NEXT %08x %u\n",id,offset) ||
           !readExact(reinterpret_cast<uint8_t*>(pcm)+offset,n,2000))return 0;
    }
    return crc(bytes)==expected?bytes/2:0;
}
unsigned record(){
    message("MMA1 TOUCH %08x\n",boot);
    esp_err_t rc=bsp_audio_voice_open(rate,true);
    if(rc!=ESP_OK){message("MMA1 MIC_OPEN %08x\n",unsigned(rc));return 0;}
    show(Mood::Listen);
    const auto start=now();
    int16_t stereo[block*2];
    unsigned frames=0;
    // Ignore the DMA ring from before the press, including the partially filled descriptor.
    unsigned discard=BSP_AUDIO_DMA_DESCRIPTORS*BSP_AUDIO_DMA_FRAMES+BSP_AUDIO_DMA_FRAMES;
    while(held && frames<max_record && now()-start<12000){
        size_t got=0;
        const size_t want=std::min(sizeof(stereo),size_t(max_record-frames)*4);
        if(bsp_audio_voice_read(stereo,want,&got,300)!=ESP_OK || got==0 || got%4){
            message("MMA1 MIC_READ %u\n",unsigned(got));frames=0;break;
        }
        if(!held)break;
        unsigned n=got/4;
        if(discard){
            discard-=std::min(discard,n);
            continue;
        }
        for(unsigned i=0;i<n;++i)pcm[frames+i]=(int(stereo[2*i])+stereo[2*i+1])/2;
        level=envelope(pcm+frames,n);
        frames+=n;
        progress=100*frames/max_record;
    }
    if(bsp_audio_voice_close()!=ESP_OK)return 0;
    message("MMA1 CAPTURE %u %u\n",frames,now()-start);
    return frames;
}
#ifdef MINUTE_GATE_D
bool gatePause=false;
#endif
bool play(unsigned n){
    if(bsp_audio_voice_open(rate,false)!=ESP_OK)return false;
    if(bsp_audio_voice_mute(false)!=ESP_OK){bsp_audio_voice_close();return false;}
    vTaskDelay(pdMS_TO_TICKS(40));
    message("MMA1 PLAYBACK %u\n",n);
    interrupt=false;
    show(Mood::Speak);
    int16_t stereo[block*2];
    bool good=true;
    for(unsigned i=0;i<n&&!interrupt;i+=block){
        unsigned count=std::min(unsigned(block),n-i);
#ifdef MINUTE_GATE_D
        if(gatePause&&i>=unsigned(block)*4){gatePause=false;interrupt=true;break;}
#endif
        for(unsigned k=0;k<count;k++)stereo[k*2]=stereo[k*2+1]=pcm[i+k];
        level=envelope(pcm+i,count);
        size_t wrote=0;
        if(bsp_audio_voice_write(stereo,count*4,&wrote,500)!=ESP_OK || wrote!=count*4){good=false;break;}
    }
    if(!interrupt)vTaskDelay(pdMS_TO_TICKS(90));
    bsp_audio_voice_mute(true);
    return bsp_audio_voice_close()==ESP_OK && good;
}
#include "timing.inc"
#include "live.inc"
#include "duplex.inc"
#ifdef MINUTE_DSP_AB
#include "nvs_flash.h"
#include "dsp_ab.inc"
#endif
#ifdef MINUTE_ACOUSTIC_LAB
#include "acoustic.inc"
#endif
#include "inbox.inc"
#include "sleep.inc"
#ifdef MINUTE_GATE_D
#include "gate_d.inc"
#endif
unsigned checkGateway(){
    gatewayState="Checking Vercel";
    // Verify the exact TLS and duplex path using silence only.
    Gateway test;
    auto problem=test.open(true);
    unsigned count=0;uint8_t out[961];int16_t zeros[480]={};
    if(!problem){
        unsigned start=now();
        for(;count<100;++count){
            if(!test.frame(false,zeros,out)||out[0]!=0)break;
            unsigned due=(count+1)*20,elapsed=now()-start;
            if(due>elapsed)vTaskDelay(pdMS_TO_TICKS(due-elapsed));
        }
    }
    gatewayState=problem?problem:count==100?"Vercel verified":"Stream failed";
    return count;
}
void voice(void*){
    for(;;){
        show(Mood::Idle);
        if(!backgroundPoll)lastActivity=now();
        busy=false;
        while(!ulTaskNotifyTake(pdTRUE,pdMS_TO_TICKS(80))){
            net::poll();
            if(!timing.armed())timingHold=false;
#ifndef MINUTE_DSP_AB
            inbox.poll();
#if !defined(MINUTE_ACOUSTIC_LAB) && !defined(MINUTE_GATE_D)
            sleepIfIdle();
#endif
#endif
            if(page==Page::Phone && (net::has_update()||now()-setupStart>300000)){
                if(!busy.exchange(true)){action=Action::Close;break;}
            }
            char first;
            if(usb_serial_jtag_read_bytes(&first,1,0)==1 && first=='P'){
                char cmd[170];
                if(!line(cmd,sizeof(cmd),500))continue;
#ifdef MINUTE_DSP_AB
                if(!strcmp(cmd,"FDSCOPE")||!strcmp(cmd,"FDTAIL")||!strcmp(cmd,"FDCAPTURE")||!strcmp(cmd,"FDNORMAL")||!strcmp(cmd,"FDAGGR")){
                    if(page==Page::Voice&&!busy.exchange(true))compareDSP(cmd);
                    continue;
                }
#endif
#ifdef MINUTE_GATE_D
                if(!strncmp(cmd,"D ",2)){gateD(cmd);continue;}
                if(!strcmp(cmd,"DTLS")){
                    Gateway test;
                    test.duplex=true;
                    strcpy(test.run,"ping-badbad00");
                    auto e=test.open();
                    message("MMA1 DTLS %u\n",e&&!strcmp(e,"Vercel offline"));
                    continue;
                }
                if(!strcmp(cmd,"DNET")){
                    char ssid[33]{};
                    net::network_name(ssid,sizeof(ssid));
                    message("MMA1 DNET %u %u %u\n",net::ready(),!strcmp(ssid,"Greed"),net::known("Greed"));
                    continue;
                }
                if(!strcmp(cmd,"DPAUSE")){gatePause=true;message("MMA1 DPAUSE 1\n");continue;}
                if(!strcmp(cmd,"DPOLL")){inbox.next=0;message("MMA1 DPOLL 1\n");continue;}
#endif
#ifdef MINUTE_ACOUSTIC_LAB
                unsigned ticks=0,nonce=0,profile=3,overlay=0,trialVolume=0;
                if(sscanf(cmd,"ROOM %x %u %u %u %u",&nonce,&ticks,&profile,&overlay,&trialVolume)>=2 && overlay<=1 && nonce==boot && profile<4 &&
                   (!trialVolume||(trialVolume>=50&&trialVolume<=80)) && ticks>=150 && ticks<=15150 && ticks%3==0 && page==Page::Voice &&
                   !timing.armed()&&!busy.exchange(true)){
                    if(!overlay||exchange(0)==96000)roomTest(ticks,profile,overlay,trialVolume);
                    else message("MMA1 ROOMREJECT\n");
                    if(overlay)memset(pcm,0,max_reply*2);
                    show(Mood::Idle);
                    busy=false;
                    continue;
                }
#endif
                if(!strncmp(cmd,"KNOWN ",6) && page==Page::Voice)
                    message("MMA1 KNOWN %u %u\n",unsigned(net::known(cmd+6)),net::count());
                if((!strncmp(cmd,"JOIN ",5)||!strncmp(cmd,"KEEP ",5)) && page==Page::Voice && !busy.exchange(true)){
                    uint8_t proof[44];
                    if(net::challenge(cmd+5,proof,cmd[0]=='K')){
                        message("MMA1 PROOF\n");
                        sendBytes(proof,sizeof(proof));
                    }else message("MMA1 UNAVAILABLE\n");
                    busy=false;
                    continue;
                }
                if(!strcmp(cmd,"WIFI") && page==Page::Voice && !busy.exchange(true)){
                    uint8_t sealed[80];
                    bool ok=readExact(sealed,sizeof(sealed),900)&&net::provision(sealed);
                    message("MMA1 WIFI %u\n",unsigned(ok));
                    if(ok)wifiLive=true;
                    busy=false;
                    continue;
                }
                if(!strcmp(cmd,"SAVED"))message("MMA1 SAVED %u\n",unsigned(net::saved_state()));
                if(!strncmp(cmd,"AIR ",4)){
                    message("MMA1 PAIRED %u\n",unsigned(net::pair(cmd+4)));
                    memset(cmd,0,sizeof(cmd));
                }
                if(!strcmp(cmd,"POWER"))message("MMA1 POWER %u %u %u\n",wakeSource,unsigned(backgroundPoll.load()),now()-lastActivity.load());
                if(strcmp(cmd,"ING")==0)message("MMA1 READY %08x 1\n",boot);
                if(strcmp(cmd,"STATUS")==0)message("MMA1 STATUS %u %u %u\n",unsigned(net::token()!=nullptr),unsigned(net::joined()),page==Page::Phone?unsigned(setupStep.load()):0);
                if(strcmp(cmd,"NET")==0)message("MMA1 NET %u %u %u\n",unsigned(net::configured()),unsigned(net::ready()),unsigned(useGateway()));
                if(strcmp(cmd,"CHECK")==0 && page==Page::Voice && !busy.exchange(true)){
                    unsigned count=checkGateway();
                    message("MMA1 CHECK %u %u\n",count,unsigned(net::ready()));
                    busy=false;
                }
                if(strcmp(cmd,"ROSTER")==0){
                    char summary[42],report[116];
                    if(useGateway()&&net::ready()&&roster.describe(summary,sizeof(summary),time(nullptr))){
                        int n=snprintf(report,sizeof(report),"MMA1 ROSTER %s %u %u %u %s\n",esp_app_get_description()->version,
                            roster.at.load(),roster.outgoing.load(),roster.incoming.load(),summary);
                        if(n>0&&n<int(sizeof(report)))sendBytes(report,n);
                    }else message("MMA1 ROSTER unavailable\n");
                }
                if(strcmp(cmd,"INBOX")==0)message("MMA1 INBOX %u %u %d\n",inbox.polls,unsigned(inbox.phase.load()),inbox.phase==Inbox::Idle?inbox.result:0);
                if((!strcmp(cmd,"TIMING")||!strcmp(cmd,"TIMINGCALL"))&&page==Page::Voice&&useGateway()&&net::ready()){
                    timing.longCall=!strcmp(cmd,"TIMINGCALL");
                    timing.armedAt=now();timingHold=true;message("MMA1 ARMED %08x\n",boot);
                }
                if(!strcmp(cmd,"DISARM")){timing.armedAt=0;timingHold=false;}
                if(strcmp(cmd,"VOL")==0)message("MMA1 VOLUME %u\n",unsigned(volume.load()));
                if(strcmp(cmd,"LIVE")==0 || strcmp(cmd,"BATCH")==0){
                    liveArmed=strcmp(cmd,"LIVE")==0;
                    wifiLive=net::configured();
                    show(Mood::Idle);
                    message("MMA1 LIVE %u\n",unsigned(liveArmed));
                }
                if(!strcmp(cmd,"FDWIRE")&&page==Page::Voice&&!timing.armed()&&!busy.exchange(true)){
                    duplexWireCheck();
                    busy=false;
                    continue;
                }
                if((!strcmp(cmd,"FDLAB")||!strcmp(cmd,"FDLINK"))&&page==Page::Voice&&!timing.armed()&&!busy.exchange(true)){
                    const int n=exchange(0);
                    const bool link=!strcmp(cmd,"FDLINK");
                    Gateway probe;
                    probe.duplex=probe.probe=true;
                    if(n>0&&n%(block*2)==0&&(!link||!probe.open(false,true))&&
                       duplexCall(link?&probe:nullptr,n/(block*2))){
                        if(message("MMA1 FDRESULT %u %08x\n",n,crc(n)))sendBytes(pcm,n);
                    }else message("MMA1 FDFAILED\n");
                    show(Mood::Idle);
                    memset(pcm,0,max_reply*2);
                    busy=false;
                    continue;
                }
                if(strcmp(cmd,"LOOP")==0 && !busy.exchange(true)){
                    streamConversation(true);
                    show(Mood::Idle);
                    busy=false;
                }
                bool extended=!strcmp(cmd,"EXTENDED");
                bool muted=extended||!strcmp(cmd,"QUIET");
                bool compactFixture=muted||!strcmp(cmd,"LONG");
                if((compactFixture||!strcmp(cmd,"BENCH")||!strcmp(cmd,"FIXED"))&&page==Page::Voice&&!busy.exchange(true)){
                    // Never route a USB fixture through the real profile or mailbox.
                    int samples=exchange(0);
                    bool ok=false;
                    uint8_t *extra=nullptr;
                    const int stride=compactFixture?ima::bytes/2:block;
                    if(samples>0&&samples%stride==0&&net::ready()&&useGateway()){
                        // Allocate the silent extension only in the isolated lab.
                        // A zero-initialized IMA block decodes as PCM silence.
                        if(extended){
                            extra=static_cast<uint8_t*>(heap_caps_calloc(extendedFrames,ima::bytes,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT));
                            if(extra)memcpy(extra,pcm,samples*2);
                        }
                        Gateway test;
                        if((!extended||extra)&&!test.open(false,true,!strcmp(cmd,"FIXED")))
                            ok=streamConversation(true,&test,extended?extendedFrames:samples/stride,compactFixture,muted,extra);
                    }
                    if(ok&&!endLive){
                        const unsigned bytes=extended?extendedFrames*ima::bytes:unsigned(samples)*2;
                        auto trace=extended?extra:reinterpret_cast<uint8_t*>(pcm);
                        message("MMA1 BENCH %u %08x\n",bytes,esp_rom_crc32_le(0,trace,bytes));
                        sendBytes(trace,bytes);
                    }else message("MMA1 BENCH_FAILED\n");
                    heap_caps_free(extra);
                    memset(pcm,0,max_reply*2);
                    show(Mood::Idle);
                    busy=false;
                }
                if(strcmp(cmd,"TEST")==0 && !busy.exchange(true)){
                    // A host playback check never opens either microphone.
                    int samples=exchange(0);
                    if(samples>0 && play(samples))message("MMA1 DONE %08x %u\n",boot,samples);
                    else message("MMA1 TEST_FAILED %08x\n",boot);
                    memset(pcm,0,max_reply*2);
                    show(Mood::Idle);
                    busy=false;
                }
            }
        }
        wakeDisplay();
        const auto cmd=action.exchange(Action::None);
        if(cmd==Action::Phone){
            show(Mood::Think);page=Page::Voice;
            if(net::start_setup(instructions,sizeof(instructions))){
                gatewayState="Voice idle";
                setupStart=now();setupStep=1;page=Page::Phone;
            }else{
                net::stop_setup();page=Page::Voice;show(Mood::Error,"Setup failed");vTaskDelay(pdMS_TO_TICKS(1800));
            }
            continue;
        }
        if(cmd==Action::Close){
            page=Page::Voice;net::stop_setup();wifiLive=true;continue;
        }
        if(cmd==Action::Quieter || cmd==Action::Louder){
            if(!adjust_volume(cmd==Action::Louder?5:-5)){
                page=Page::Voice;show(Mood::Error,"Volume error");vTaskDelay(pdMS_TO_TICKS(1600));
            }
            continue;
        }
        if(cmd==Action::Check){checkGateway();continue;}
        if(cmd==Action::Test){
            page=Page::Voice;
            for(unsigned i=0;i<rate;++i){
                float phase=(i%(rate/2))/float(rate/2);
                pcm[i]=int16_t(6500*sinf(3.14159265f*phase)*sinf((i<rate/2?330.f:440.f)*6.2831853f*phase));
            }
            if(!play(rate)){show(Mood::Error,"Audio error");vTaskDelay(pdMS_TO_TICKS(1600));}
            continue;
        }
        bool measure=cmd==Action::Measure;
        const bool answering=cmd==Action::Answer;
        const bool incoming=cmd==Action::Incoming;
        if(!measure&&cmd!=Action::Talk&&!answering&&!incoming)continue;
        if(incoming&&inbox.generation!=touches.load())continue;
        if((incoming||answering)&&(!useGateway()||!autoMic||page!=Page::Voice||!net::ready()))continue;
        if(measure){
            timingHold=false;
            if(!useGateway()||!net::ready()||!timing.begin())continue;
            message("MMA1 MEASURING\n");
        }
        if(!net::configured() && !liveArmed && wifiLive){
            show(Mood::Error,"Set up Wi-Fi");vTaskDelay(pdMS_TO_TICKS(1600));continue;
        }
        if(useGateway()){
            show(Mood::Think);
            Gateway gateway;
            gateway.duplex=true;
            gatewayState="Contacting server";
            if(incoming)gateway.inboxKey=inbox.item;
            if(answering)gateway.questionKey=inbox.item;
            const char *problem=gateway.open(false,measure);
            if(!problem)gatewayState="Voice connected";
            if(!problem&&incoming&&(touches.load()!=inbox.generation||!autoMic||page!=Page::Voice))
                problem="Live cancelled";
            if(!problem&&answering&&(touches.load()!=inbox.window.generation||!autoMic||now()-inbox.window.played>=12000))
                problem="Question ended";
            if(!problem && !duplexCall(&gateway,0,-1,answering?30000:CallPolicy::limitMs))problem="Live link lost";
            lastEnd=gateway.reason?gateway.reason:problem?problem:endLive?"Ended by tap":measure?"Test complete":"Time limit";
            if(measure){show(Mood::Think);timing.finish();message("MMA1 TIMED %08x\n",boot);}
            inbox.next=now()+(incoming?Inbox::pollMs:2200);
            gatewayState=problem?problem:"Voice idle";
            if(problem){show(Mood::Error,problem);vTaskDelay(pdMS_TO_TICKS(1900));}
            continue;
        }
        if(liveArmed){
            show(Mood::Think);
            if(!streamConversation(false)){
                show(Mood::Error,"Live link lost");vTaskDelay(pdMS_TO_TICKS(1600));
            }
            continue;
        }
        const unsigned n=record();
        const char *err=nullptr;
        if(!n)err="Hold longer";
        else if(n<rate/4)err="Hold longer";
        else {
            show(Mood::Think);
            bool direct=net::configured();
            int samples=direct?net::turn(pcm,n,max_reply):int(exchange(n));
            if(samples<=0)err=!direct&&samples==0?"Check relay":samples==-401?"Check token":samples==-1?"Check Wi-Fi":"Server error";
            else if(!play(samples))err="Audio error";
            else message("MMA1 DONE %08x %u\n",boot,samples);
        }
        memset(pcm,0,max_reply*2);
        if(err){message("MMA1 ERROR %08x %u\n",boot,n);show(Mood::Error,err);vTaskDelay(pdMS_TO_TICKS(1800));}
    }
}
}
extern "C" void app_main(){
    restorePower();
    boot=esp_random();
    pixels=static_cast<uint16_t*>(heap_caps_malloc(360*360*2,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT));
    pcm=static_cast<int16_t*>(heap_caps_malloc(max_reply*2,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT));
    ESP_ERROR_CHECK(pixels && pcm?ESP_OK:ESP_ERR_NO_MEM);
    ESP_ERROR_CHECK(bsp_display_start()?ESP_OK:ESP_FAIL);
    busy=true;
    if(!bsp_display_lock(UINT32_MAX))return;
    auto screen=lv_screen_active();
    lv_obj_remove_flag(screen,LV_OBJ_FLAG_SCROLLABLE);
    canvas=lv_canvas_create(screen);
    lv_canvas_set_buffer(canvas,pixels,360,360,LV_COLOR_FORMAT_RGB565);
    lv_obj_add_flag(canvas,LV_OBJ_FLAG_CLICKABLE);
    lv_obj_remove_flag(canvas,LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_add_event_cb(canvas,touch,LV_EVENT_ALL,nullptr);
    auto text=[&](const char *s,int y,const lv_font_t *font){
        auto w=lv_label_create(screen);
        lv_obj_remove_flag(w,LV_OBJ_FLAG_CLICKABLE);
        lv_obj_set_style_text_font(w,font,0);
        lv_obj_set_style_text_color(w,lv_color_hex(0xffc079),0);
        lv_obj_set_style_text_align(w,LV_TEXT_ALIGN_CENTER,0);
        lv_label_set_text(w,s);
        lv_obj_align(w,LV_ALIGN_CENTER,0,y);
        return w;
    };
    for(int i=0;i<6;++i){
        rows[i]=text("",i*50-125,i==0?&lv_font_montserrat_16:&lv_font_montserrat_20);
        lv_obj_set_style_text_color(rows[i],lv_color_hex(i==0?0xff871a:i==5?0xffbe5b:0xfff0cc),0);
    }
    panel=text("",-25,&lv_font_montserrat_16);
    lv_obj_set_style_text_line_space(panel,8,0);
    lv_obj_add_flag(panel,LV_OBJ_FLAG_HIDDEN);
    stepTitle=text("",-122,&lv_font_montserrat_18);
    stepHelp=text("",124,&lv_font_montserrat_16);
    qr=lv_qrcode_create(screen);
    lv_qrcode_set_size(qr,200);
    lv_qrcode_set_quiet_zone(qr,true);
    lv_qrcode_set_dark_color(qr,lv_color_black());
    lv_qrcode_set_light_color(qr,lv_color_white());
    lv_obj_align(qr,LV_ALIGN_CENTER,0,0);
    lv_obj_remove_flag(qr,LV_OBJ_FLAG_CLICKABLE);
#ifdef MINUTE_DSP_AB
    ESP_ERROR_CHECK(nvs_flash_init());
#else
    net::init();
#endif
    load_settings();
#if defined(MINUTE_FROZEN_DUPLEX) || defined(MINUTE_SHADOW)
    volume.store(80); // Match acquisition gain in RAM without writing NVS.
#endif
    redraw(nullptr);
    lv_timer_create(redraw,50,nullptr);
    bsp_display_unlock();
    ESP_ERROR_CHECK(bsp_display_brightness_set(backgroundPoll?0:60));
    ESP_ERROR_CHECK(bsp_display_show());
#ifndef MINUTE_DSP_AB
    // Do not hold LVGL's lock across the radio scan on a timer wake.
    net::startStation();
#endif
    usb_serial_jtag_driver_config_t usb={};
    usb.rx_buffer_size=8192;usb.tx_buffer_size=8192;
    ESP_ERROR_CHECK(usb_serial_jtag_driver_install(&usb));
    if(bsp_audio_init_voice_24k()!=ESP_OK || bsp_extra_codec_init()!=ESP_OK ||
       bsp_extra_codec_volume_set(volume.load(),nullptr)!=ESP_OK ||
       bsp_extra_audio_session_acquire(BSP_EXTRA_AUDIO_OWNER_RECORDER)!=ESP_OK){
        show(Mood::Error,"Audio error");return;
    }
    esp_log_level_set("*",ESP_LOG_NONE);
    ESP_ERROR_CHECK(xTaskCreatePinnedToCore(voice,"minute_voice",24576,nullptr,5,&worker,1)==pdPASS?ESP_OK:ESP_ERR_NO_MEM);
}
