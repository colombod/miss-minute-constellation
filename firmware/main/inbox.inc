#include "question.h"
// HTTP runs on a separate task with a snapshot of the paired endpoint.
// Only the voice task can touch the codec, change profiles or claim playback.
#include "esp_http_client.h"
struct Inbox {
    char url[152],auth[180],item[40];
    int16_t *audio=nullptr;
    static constexpr unsigned pollMs=45000;
    static constexpr int incomingCall=-3;
    unsigned next=0,generation=0;
    bool offerLive=false,openLive=false;
    bool ack=false,binary=false,event=false,question=false;
    QuestionWindow window;
    enum Phase {Idle,Fetching,Ready};
    std::atomic<Phase> phase{Idle};
    int result=0;
    char pendingRoster[48]{};
    unsigned polls=0;
    int request(){
        esp_http_client_config_t cfg={};
        cfg.url=url;cfg.crt_bundle_attach=esp_crt_bundle_attach;
        cfg.method=ack?HTTP_METHOD_POST:HTTP_METHOD_GET;
        cfg.timeout_ms=22000;cfg.disable_auto_redirect=true;
        cfg.user_data=this;
        cfg.event_handler=[](esp_http_client_event_t *e)->esp_err_t{
            if(e->event_id==HTTP_EVENT_ON_HEADER&&e->header_key&&e->header_value){
                auto *self=static_cast<Inbox*>(e->user_data);
                if(!strcasecmp(e->header_key,"X-Minute-Item")&&strlen(e->header_value)==36&&
                   strspn(e->header_value,"0123456789abcdef-")==36)
                    strcpy(self->item,e->header_value);
                if(self->offerLive&&!self->ack&&!strcasecmp(e->header_key,"X-Minute-Live"))
                    self->openLive=!strcmp(e->header_value,"1");
                if(!self->ack&&!strcasecmp(e->header_key,"X-Minute-Event")){
                    self->question=!strcmp(e->header_value,"question");
                    self->event=self->question||!strcmp(e->header_value,"notice");
                }
                if(!self->ack&&!strcasecmp(e->header_key,"X-Minute-Roster")&&
                    strlen(e->header_value)<sizeof(self->pendingRoster))
                    strcpy(self->pendingRoster,e->header_value);
                if(!strcasecmp(e->header_key,"Content-Type"))
                    self->binary=!strcasecmp(e->header_value,"application/octet-stream");
            }
            return ESP_OK;
        };
        auto c=esp_http_client_init(&cfg);
        if(!c)return -1;
        auto finish=[&](int code){esp_http_client_close(c);esp_http_client_cleanup(c);return code;};
        esp_http_client_set_header(c,"Authorization",auth);
#ifdef MINUTE_GATE_D
        char state[40],ssid[33]{};
        net::network_name(ssid,sizeof(ssid));
        snprintf(state,sizeof(state),"%08x-%u-%u",boot,unsigned(usb_serial_jtag_is_connected()),unsigned(!strcmp(ssid,"Greed")));
        esp_http_client_set_header(c,"X-Minute-Bench",state);
#endif
        if(ack){
            esp_http_client_set_header(c,"X-Minute-Ack",item);
            if(event)esp_http_client_set_header(c,"X-Minute-Event","played");
        }else{
            esp_http_client_set_header(c,"X-Minute-Events","1");
            if(offerLive)esp_http_client_set_header(c,"X-Minute-Live","1");
        }
        if(esp_http_client_open(c,0)!=ESP_OK)return finish(-1);
        auto length=esp_http_client_fetch_headers(c);
        int status=esp_http_client_get_status_code(c);
        if(status==204&&openLive&&!ack)return finish(item[0]?incomingCall:-1);
        if(status==204)return finish(0);
        if(status==202)return finish(-2);
        if(ack||status!=200||!binary||!item[0]||length<0||length>max_reply*2)return finish(-1);
        // Auto Live polls carry no PCM. Allocate only for legacy playback.
        if(!audio)audio=static_cast<int16_t*>(heap_caps_malloc(max_reply*2,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT));
        if(!audio)return finish(-1);
        int total=0;
        while(total<int(max_reply*2)){
            int n=esp_http_client_read(c,reinterpret_cast<char*>(audio)+total,max_reply*2-total);
            if(n<0)return finish(-1);
            if(!n)break;
            total+=n;
        }
        if(!total||total%2||!esp_http_client_is_complete_data_received(c))return finish(-1);
        return finish(total/2);
    }
    void start(){
        phase=Fetching;
        if(xTaskCreate([](void *p){
            auto *self=static_cast<Inbox*>(p);
            self->result=self->request();
            self->phase=Ready;
            vTaskDelete(nullptr);
        },"minute_inbox",12288,this,3,nullptr)!=pdPASS){
            result=-1;phase=Ready;
        }
    }
    void poll(){
        if(phase==Fetching||busy||!useGateway()||!net::ready())return;
        if(phase==Ready){
            if(strcmp(auth+7,net::token())||strncmp(url+8,net::host(),strlen(net::host()))){
                phase=Idle;ack=false;next=0;return;
            }
            if(!ack&&result!=-1)roster.accept(pendingRoster,time(nullptr));
            if(result==incomingCall){
                phase=Idle;
                ++polls;
                next=now()+pollMs;
                if(!autoMic||page!=Page::Voice||held||generation!=touches.load())return;
                wakeDisplay();
                trigger(Action::Incoming);
                return;
            }
            if(result>0){
                if(page!=Page::Voice||held||busy.exchange(true))return;
                wakeDisplay();
                memcpy(pcm,audio,result*2);
                const auto before=touches.load();
                bool heard=play(result)&&!interrupt;
#ifdef MINUTE_GATE_D
                message("MMA1 DHEARD %u %u\n",unsigned(heard),result);
#endif
                show(Mood::Idle);
                busy=false;
                if(heard){
                    window.arm(question,autoMic,now(),before);
                    ack=true;start();return;
                }
                gatewayState="Eve reply paused";
                next=now()+120000;
            }else{
                ++polls;
                gatewayState=result==-2?"Eve working":result<0?"Eve retry":"Eve connected";
                next=now()+(result==-2?6000:result<0?30000:ack?1200:pollMs);
            }
            if(ack&&event){
                const bool open=window.consume(result==0,autoMic,now(),touches.load());
                // A stale event must not block other notifications forever.
                if(result<0&&now()-window.played>=120000)ack=false;
                if(open&&page==Page::Voice&&!held)trigger(Action::Answer);
            }
            if(result==0||result>0)ack=false;
            phase=Idle;
            return;
        }
        if(page!=Page::Voice||(next&&int32_t(now()-next)<0))return;
        if(!ack){
            snprintf(url,sizeof(url),"https://%s/api/inbox",net::host());
            snprintf(auth,sizeof(auth),"Bearer %s",net::token());
            generation=touches.load();offerLive=autoMic;openLive=false;
            pendingRoster[0]=0;item[0]=0;binary=event=question=false;
        }else if(strcmp(auth+7,net::token())){ack=false;return;}
        start();
    }
} inbox;
