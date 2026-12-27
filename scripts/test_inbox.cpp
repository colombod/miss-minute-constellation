// Execute the firmware state machine, replacing only the platform and I/O.
#include <atomic>
#include <ctime>
#include "../firmware/main/roster.hpp"
Roster roster;
#include <cassert>
#include <cstdio>
#include <cstring>
#include <cstdint>
#include <string>
#include <algorithm>
constexpr int HTTP_METHOD_GET=0,HTTP_METHOD_POST=1,HTTP_EVENT_ON_HEADER=1;
constexpr int ESP_OK=0,pdPASS=1,MALLOC_CAP_SPIRAM=1,MALLOC_CAP_8BIT=2;
using esp_err_t=int;
struct esp_http_client_event_t {
    int event_id;
    const char *header_key,*header_value;
    void *user_data;
};
struct esp_http_client_config_t {
    const char *url;
    int crt_bundle_attach,method,timeout_ms;
    bool disable_auto_redirect;
    void *user_data;
    int (*event_handler)(esp_http_client_event_t*);
};
int esp_crt_bundle_attach=1;
using Client=esp_http_client_config_t*;
const char id[]="12345678-1234-1234-1234-123456789abc";
int status=200,reads=0,acks=0,played=0,remaining=0;
bool complete=true,online=false;
std::atomic<bool> autoMic{false};
std::atomic<unsigned> touches{0};
int opened=0,events=0;
enum class Action { Answer, Incoming };
int calls=0,offers=0;
bool invite=false;
void trigger(Action a){if(a==Action::Incoming)++calls;else ++opened;}
const char *kind=nullptr;
std::string pairing="synthetic";
Client esp_http_client_init(Client c){
    assert(c->disable_auto_redirect&&c->crt_bundle_attach);
    assert(std::string(c->url)=="https://example.invalid/api/inbox");
    return c;
}
void esp_http_client_set_header(Client c,const char *name,const char *value){
    if(!strcmp(name,"Authorization"))assert("Bearer "+pairing==value);
    else if(!strcmp(name,"X-Minute-Live")){assert(autoMic&&c->method==HTTP_METHOD_GET&&!strcmp(value,"1"));++offers;}
    else if(!strcmp(name,"X-Minute-Events"))assert(c->method==HTTP_METHOD_GET&&!strcmp(value,"1"));
    else if(!strcmp(name,"X-Minute-Event")){
        assert(c->method==HTTP_METHOD_POST&&!strcmp(value,"played"));
        ++events;
    }else {
        assert(c->method==HTTP_METHOD_POST&&!strcmp(name,"X-Minute-Ack")&&!strcmp(value,id));
        ++acks;
    }
}
int esp_http_client_open(Client c,int){
    if(c->method==HTTP_METHOD_GET)++reads;
    return ESP_OK;
}
int esp_http_client_fetch_headers(Client c){
    remaining=36000;
    if(invite){
        esp_http_client_event_t event{HTTP_EVENT_ON_HEADER,"X-Minute-Live","1",c->user_data};
        c->event_handler(&event);
        event.header_key="X-Minute-Item";event.header_value=id;
        c->event_handler(&event);
    }
    if(status==200){
        esp_http_client_event_t event{HTTP_EVENT_ON_HEADER,"Content-Type","application/octet-stream",c->user_data};
        c->event_handler(&event);
        if(kind){
            event.header_key="X-Minute-Event";event.header_value=kind;
            c->event_handler(&event);
        }
        event.header_key="X-Minute-Item";event.header_value=id;
        c->event_handler(&event);
    }
    return remaining;
}
int esp_http_client_get_status_code(Client){return status;}
int esp_http_client_read(Client,char *dst,int len){
    int n=std::min({len,remaining,4096});
    memset(dst,2,n);remaining-=n;
    return n;
}
bool esp_http_client_is_complete_data_received(Client){return complete;}
void esp_http_client_close(Client){}
void esp_http_client_cleanup(Client){}
void vTaskDelete(void*){}
int xTaskCreate(void (*run)(void*),const char*,int,void *arg,int,void*){
    run(arg);return pdPASS;
}
constexpr unsigned max_reply=24000;
int16_t pcm[max_reply],memory[max_reply];
void *heap_caps_malloc(unsigned bytes,int){assert(bytes==sizeof(memory));return memory;}
namespace net {
    bool ready(){return online;}
    const char *token(){return pairing.c_str();}
    const char *host(){return "example.invalid";}
}
bool useGateway(){return true;}
bool held=false,interrupt=false;
std::atomic<bool> busy{false};
enum class Mood {Idle};
enum class Page {Voice,Settings};
Page page=Page::Voice;
void show(Mood){}
unsigned clockMs=100;
unsigned now(){return clockMs;}
const char *gatewayState="";
bool play(int n){
    assert(n==18000&&pcm[0]==514&&pcm[n-1]==514&&busy);
    ++played;return true;
}
static int displayWakes=0;
void wakeDisplay(){++displayWakes;}
#include "../firmware/main/inbox.inc"

int main(){
    inbox.poll();
    assert(!reads&&!played);
    online=true;
    complete=false;
    inbox.poll();inbox.poll();
    assert(reads==1&&!played&&!acks);
    complete=true;
    clockMs+=30001;
    inbox.poll();
    pairing="replaced";
    inbox.poll();
    assert(reads==2&&!played&&!acks&&!displayWakes);
    inbox.poll();
    page=Page::Settings;
    inbox.poll();
    assert(!played&&!acks);
    page=Page::Voice;interrupt=true;
    inbox.poll();
    assert(played==1&&!acks&&displayWakes==1);
    interrupt=false;online=false;clockMs+=121000;
    inbox.poll();
    assert(reads==3);
    online=true;
    inbox.poll();
    status=502; // first ACK fails, even though playback succeeded
    inbox.poll();inbox.poll();
    assert(reads==4&&played==2&&acks==1&&inbox.ack);
    online=false;clockMs+=30001;
    inbox.poll();assert(acks==1);
    online=true;status=204;
    inbox.poll();inbox.poll();
    assert(played==2&&acks==2&&!inbox.ack);
    clockMs+=1201;
    inbox.poll();inbox.poll();
    assert(reads==5&&played==2&&acks==2&&displayWakes==2);
    auto deliver=[](const char *type,bool optIn,bool tap,int response){
        kind=type;autoMic=optIn;clockMs+=50000;
        status=200;
        inbox.poll();
        status=response;
        inbox.poll();
        if(tap)++touches;
        inbox.poll();
    };
    deliver("notice",true,false,204);
    deliver("question",false,false,204);
    deliver("question",true,true,204);
    assert(events==3&&opened==0);
    deliver("question",true,false,204);
    assert(events==4&&opened==1);
    deliver("question",true,false,502);
    assert(events==5&&opened==1);
    clockMs+=30001;status=204;inbox.poll();inbox.poll();
    assert(events==6&&opened==1);
    assert(displayWakes==played);
    const int oldPlayed=played,oldAcks=acks,oldOffers=offers;
    invite=true;status=204;autoMic=true;
    clockMs+=50000;inbox.poll();++touches;inbox.poll();
    clockMs+=50000;inbox.poll();autoMic=false;inbox.poll();
    clockMs+=50000;inbox.poll();inbox.poll();
    assert(calls==0&&offers==oldOffers+2);
    autoMic=true;
    clockMs+=50000;inbox.poll();inbox.poll();
    assert(calls==1&&displayWakes==played+1&&!strcmp(inbox.item,id));
    assert(inbox.phase==Inbox::Idle&&!inbox.ack&&played==oldPlayed&&acks==oldAcks);
    puts("Inbox offline, truncated, stale, interrupted and ACK retry cases passed");
}
