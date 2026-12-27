#pragma once
#include "esp_crt_bundle.h"
#include "esp_transport_ssl.h"
#include "esp_transport_ws.h"
#include "esp_wifi.h"
#include "lwip/sockets.h"
#include "network.hpp"
#include <atomic>
#include "playout.hpp"
#include "ima.hpp"
#include "call_policy.hpp"
#include <cstdio>
#include <cstring>

// The only remote address comes from the authenticated HTTPS profile.
// One task owns TLS. The codec task never waits on the link in adaptive mode.
class Gateway {
    esp_transport_handle_t tls=nullptr,ws=nullptr;
    wifi_ps_type_t ps=WIFI_PS_MIN_MODEM;
    bool changed=false;
    int sent=0;
public:
    static constexpr int lead=16;
    bool adaptive=false,duplex=false,probe=false;
    const char *reason=nullptr;
    const char *questionKey=nullptr,*inboxKey=nullptr;
    static constexpr unsigned capacity=240,batch=3;
    static_assert(capacity<255 && capacity%batch==0);
    struct Slot {unsigned at,delay;uint8_t audio[961],evidence;};
    Slot *slots=nullptr;
    uint8_t evidence=0;
    unsigned speechAge=0;
    bool repeatPrompt=false;
    enum Failure : unsigned { None, WriteFailed, PollFailed, ReadFailed, InvalidAudio, Backlog };
    std::atomic<unsigned> firstFailure{None};
    void fail(Failure code){
        unsigned expected=None;
        if(!closing)firstFailure.compare_exchange_strong(expected,code);
    }
#if defined(MINUTE_DSP_AB) && defined(MINUTE_RESPONSE_SCOPE)
    // Only the USB test image has the local reply source. No socket.
    bool simulated=false,retired=false;
    void simulateReturn(){
        const unsigned n=offered;
        if(!n)return;
        auto &slot=slots[(n-1)%capacity];
        bool cut=slot.evidence==1;
        if(n==181)retired=false;
        if(cut)retired=true;
        const bool voice=!retired&&n<=360;
        memset(slot.audio,voice?3:0,sizeof(slot.audio));
        slot.audio[0]=cut?8:voice?(35|((n==1||n==181)?64:0)):2;
        slot.delay=20;
        returned=n;
    }
#endif
    std::atomic<unsigned> offered{0},returned{0};
    std::atomic<bool> closing{false},finished{true};
    std::atomic<unsigned> polls{0},readable{0};
    unsigned measured=0,maxDelay=0,ageSum=0,played=0,delays[101]={};
    Playout playout;
    bool transient=false;
    std::atomic<bool> repairing{false},abandon{false};
    const char *repairError=nullptr;
    unsigned waitMs=0;
#ifdef MINUTE_GATE_D
    char run[44]="battery";
    unsigned connection=0,trialTicks=0;
    uint16_t *rtt=nullptr;
    unsigned batches=0,maxSend=0,maxRead=0,maxQueue=0;
    bool qos=false;
#endif
    ~Gateway(){
        abandon=true;
        joinRepair();
        release();
    }
    void joinRepair(){while(repairing)vTaskDelay(1);}
    void release(){
        closing=true;
        while(!finished)vTaskDelay(1);
        heap_caps_free(slots);
        if(ws){esp_transport_close(ws);esp_transport_destroy(ws);}
        if(tls)esp_transport_destroy(tls);
        if(changed)esp_wifi_set_ps(ps);
        changed=false;slots=nullptr;ws=tls=nullptr;
    }
    // The codec task uses only repairing while the repair task owns the link.
    // No PCM from the failed epoch is carried onto the new socket.
    bool repair(unsigned delayMs){
        closing=true;
        repairError=nullptr;
        waitMs=delayMs;
        repairing=true;
        if(xTaskCreate([](void *arg){
            auto *g=static_cast<Gateway*>(arg);
            g->release();
            for(unsigned ms=0;ms<g->waitMs&&!g->abandon;ms+=50)vTaskDelay(pdMS_TO_TICKS(50));
            if(!g->abandon){
                g->offered=0;g->returned=0;g->measured=0;
                g->maxDelay=g->ageSum=g->played=0;
                memset(g->delays,0,sizeof(g->delays));
                g->playout=Playout{};
                g->reason=nullptr;g->transient=false;g->closing=false;
                g->repairError=g->open();
            }
            g->repairing=false;
            vTaskDelete(nullptr);
        },"minute_relink",12288,this,4,nullptr)==pdPASS)return true;
        repairing=false;
        return false;
    }
    const char *open(bool check=false,bool lab=false,bool fixed=false){
        if(probe&&(check||!lab||fixed||!duplex))return "Probe only";
        if(!net::ready())return "Check Wi-Fi";
        if(!net::token())return "Check pairing";
        if(esp_wifi_get_ps(&ps)==ESP_OK)changed=esp_wifi_set_ps(WIFI_PS_NONE)==ESP_OK;
        tls=esp_transport_ssl_init();
        if(!tls)return "Memory low";
        esp_transport_ssl_crt_bundle_attach(tls,esp_crt_bundle_attach);
#ifdef MINUTE_GATE_D
        if(!strcmp(run,"ping-badbad00"))esp_transport_ssl_set_common_name(tls,"wrong.invalid");
#endif
        ws=esp_transport_ws_init(tls);
        if(!ws)return "Memory low";
        esp_transport_ws_set_path(ws,"/api/voice");
        char auth[155];
        snprintf(auth,sizeof(auth),"Bearer %s",net::token());
        adaptive=!check&&!fixed;
        if(duplex&&!probe&&adaptive)playout.continuousFloor=70;
        char headers[320];
        snprintf(headers,sizeof(headers),"X-Minute-Buffer: %s\r\n%s%s%s%s",adaptive?"adaptive":"16",adaptive?"X-Minute-Codec: ima3\r\nX-Minute-Sparse: 1\r\n":"",
                 duplex?"X-Minute-Audio: fd1\r\n":"",lab?"X-Minute-Lab: 1\r\n":"",probe?"X-Minute-Check: 1\r\n":"");
#ifdef MINUTE_RESPONSE_SCOPE
        if(duplex&&adaptive&&!probe)strcat(headers,"X-Minute-Scope: 1\r\n");
#endif
#ifdef MINUTE_GATE_D
        if(!duplex||!adaptive)return "Diagnostic only";
        snprintf(headers+strlen(headers),sizeof(headers)-strlen(headers),
                 "X-Minute-Run: %s\r\nX-Minute-Epoch: %u\r\n",run,connection++);
#endif
        // Only the automatic call inherits this event. A reconnect cannot
        // silently turn the next utterance into a second reply.
        if(inboxKey&&duplex&&adaptive&&!lab&&!probe&&!check&&strlen(inboxKey)==36&&
           strspn(inboxKey,"0123456789abcdef-")==36){
            snprintf(headers+strlen(headers),sizeof(headers)-strlen(headers),
                     "X-Minute-Inbox: %s\r\n",inboxKey);
            inboxKey=nullptr;
        }
        if(questionKey&&duplex&&adaptive&&!lab&&!probe&&strlen(questionKey)==36&&
           strspn(questionKey,"0123456789abcdef-")==36){
            snprintf(headers+strlen(headers),sizeof(headers)-strlen(headers),
                     "X-Minute-Question: %s\r\n",questionKey);
            questionKey=nullptr;
        }
        if(esp_transport_ws_set_auth(ws,auth)!=ESP_OK ||
           esp_transport_ws_set_headers(ws,check?"X-Minute-Check: 1\r\n":headers)!=ESP_OK)return "Link error";
        if(esp_transport_connect(ws,net::host(),443,11000)!=0)
            return esp_transport_ws_get_upgrade_request_status(ws)==401?"Check token":"Vercel offline";
        int sock=esp_transport_get_socket(tls),one=1;
        if(sock>=0)setsockopt(sock,IPPROTO_TCP,TCP_NODELAY,&one,sizeof(one));
#if defined(ESP_PLATFORM)
        // DSCP EF (precedence 5) uses the S3 multimedia access category
        // with aggregation. Restrict it to this duplex socket only.
        if(sock>=0&&duplex&&adaptive){
            int tos=46<<2;
            const int status=setsockopt(sock,IPPROTO_IP,IP_TOS,&tos,sizeof(tos));
#ifdef MINUTE_GATE_D
            qos=status==0;
#else
            (void)status;
#endif
        }
#endif
        if(adaptive){
            slots=static_cast<Slot*>(heap_caps_calloc(capacity,sizeof(Slot),MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT));
            if(!slots)return "Memory low";
            finished=false;
            if(xTaskCreate([](void *arg){
                auto *self=static_cast<Gateway*>(arg);
                self->transfer();
                self->finished=true;
                vTaskDelete(nullptr);
            },"minute_tls",12288,this,4,nullptr)!=pdPASS){
                finished=true;return "Memory low";
            }
        }
        return nullptr;
    }
    static bool expand(uint8_t *wire,int length){
        if(length==ima::bytes*batch)return true; // legacy gateway
        if(length!=3&&length!=246&&length!=489)return false;
        int offset[batch],pos=0;
        for(unsigned j=0;j<batch;j++){
            if(pos>=length)return false;
            offset[j]=pos;
            pos+=(wire[pos]&1)?ima::bytes:1;
        }
        if(pos!=length)return false;
        for(int j=batch-1;j>=0;j--){
            auto dst=wire+j*ima::bytes,src=wire+offset[j];
            if(*src&1)memmove(dst,src,ima::bytes);
            else{dst[0]=src[0];memset(dst+1,0,ima::bytes-1);}
        }
        return true;
    }
    void transfer(){
        unsigned tx=0,rx=0;
        uint8_t wire[ima::bytes*batch];
        while(!closing){
            if(tx+batch<=offered){
                for(unsigned j=0;j<batch;j++){
                    const auto &s=slots[(tx+j)%capacity];
                    auto *dst=wire+j*ima::bytes;
                    ima::convert<true>(s.audio,dst);
                    // The high nibble is padding after the 479th IMA delta.
                    if(duplex)dst[ima::bytes-1]|=(s.evidence&15)<<4;
                }
#ifdef MINUTE_GATE_D
                const unsigned t0=esp_timer_get_time()/1000;
                maxQueue=std::max(maxQueue,t0-slots[(tx+batch-1)%capacity].at);
#endif
                if(esp_transport_write(ws,reinterpret_cast<char*>(wire),sizeof(wire),1800)!=int(sizeof(wire)))return fail(WriteFailed);
#ifdef MINUTE_GATE_D
                maxSend=std::max(maxSend,unsigned(esp_timer_get_time()/1000)-t0);
#endif
                tx+=batch;
            }
            if(rx==tx){vTaskDelay(1);continue;}
            int pending=esp_transport_poll_read(ws,tx+batch<=offered?0:2);
            if(probe){
                ++polls;
                if(!pending){
                    int bytes=0;
                    if(ioctl(esp_transport_get_socket(tls),FIONREAD,&bytes)==0&&bytes>0)
                        readable=std::max(readable.load(),unsigned(bytes));
                }
            }
            if(pending<0)return fail(PollFailed);
            if(!pending)continue;
#ifdef MINUTE_GATE_D
            const unsigned readStart=esp_timer_get_time()/1000;
#endif
            if(!receive(wire,sizeof(wire)))return fail(ReadFailed);
#ifdef MINUTE_GATE_D
            maxRead=std::max(maxRead,unsigned(esp_timer_get_time()/1000)-readStart);
#endif
            for(unsigned j=0;j<batch;j++){
                auto &slot=slots[rx%capacity];
                auto data=wire+j*ima::bytes;
                if(data[3]>88)return fail(InvalidAudio);
                ima::convert<false>(data,slot.audio);
                slot.delay=unsigned(esp_timer_get_time()/1000)-slot.at;
                ++rx;
            }
#ifdef MINUTE_GATE_D
            if(rtt&&batches<trialTicks/batch)rtt[batches++]=std::min(65535u,slots[(rx-1)%capacity].delay);
#endif
            returned=rx;
        }
    }
    bool tick(bool stop,const int16_t *mic,void *reply){
        const unsigned seq=offered,ready=returned;
        while(measured<ready){
            auto &s=slots[measured%capacity];
            playout.observe(s.delay);
            maxDelay=std::max(maxDelay,s.delay);
            delays[std::min(100u,(s.delay+9)/10)]++;
            if(s.audio[0]==130)repeatPrompt=true;
            if(s.audio[0]&4){
                reason=(s.audio[0]&16)?"Idle timeout":"Upstream ended";
                return false;
            }
            if((s.audio[0]&8)&&measured>=playout.cursor)playout.cut(measured);
            ++measured;
        }
        // Observe terminal controls before deciding whether a loss is retryable.
        if(finished){reason="Wi-Fi link lost";transient=true;return false;}
        if(seq-std::min(ready,playout.cursor)>=capacity){fail(Backlog);reason="Audio backlog";transient=true;return false;}
        auto &slot=slots[seq%capacity];
        slot.at=unsigned(esp_timer_get_time()/1000);
        slot.audio[0]=stop?255:playout.previous?uint8_t(seq+1-playout.previous):0;
        slot.evidence=evidence;
        if(!stop&&speechAge&&speechAge<=254){
            slot.audio[0]=uint8_t(speechAge);
            slot.evidence=1;
        }
        speechAge=0;
        memcpy(slot.audio+1,mic,960);
        offered=seq+1;
        if(stop)playout.cut(seq+1);
        int n=playout.select(seq,ready,[&](unsigned i){return (slots[i%capacity].audio[0]&1)!=0;});
        playout.previous=0;
        if(n<0)memset(reply,0,961);
        else{
            auto &s=slots[n%capacity];
            memcpy(reply,s.audio,961);
            if(s.audio[0]&1){playout.previous=n+1;played++;ageSum+=seq-n;}
        }
        return true;
    }
    unsigned percentile()const{
        unsigned total=0;
        for(unsigned i=0;i<=100;i++){
            total+=delays[i];
            if(total*100>=95*measured)return i*10;
        }
        return 0;
    }
    bool frame(bool stop,const int16_t *mic,void *reply){
        if(adaptive)return tick(stop,mic,reply);
        char buf[961];
        buf[0]=stop?1:0;
        memcpy(buf+1,mic,960);
        if(esp_transport_write(ws,buf,sizeof(buf),1200)!=sizeof(buf))return false;
        if(++sent<=lead){memset(reply,0,sizeof(buf));return true;}
        return receive(reply);
    }
    bool receive(void *reply,int size=961){
        int expected=size;
        for(int received=0;received<expected;){
            int n=esp_transport_read(ws,static_cast<char*>(reply)+received,expected-received,1500);
            if(n<=0 || esp_transport_ws_get_read_opcode(ws)!=WS_TRANSPORT_OPCODES_BINARY ||
                esp_transport_ws_get_read_payload_len(ws)>size)return false;
            int payload=esp_transport_ws_get_read_payload_len(ws);
            if(!received&&adaptive)expected=payload;
            if(payload!=expected||n>expected-received)return false;
            received+=n;
        }
        return !adaptive||expand(static_cast<uint8_t*>(reply),expected);
    }
};
