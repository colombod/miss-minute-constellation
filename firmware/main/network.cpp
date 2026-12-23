#include "network.hpp"
#include "wifi_setup.hpp"
#include "mbedtls/gcm.h"
#include "mbedtls/md.h"
#include "mbedtls/platform_util.h"
#include "esp_crt_bundle.h"
#include "esp_http_client.h"
#include "esp_http_server.h"
#include "esp_netif_sntp.h"
#include "esp_random.h"
#include "esp_wifi.h"
#include "nvs_flash.h"
#include "nvs.h"
#include "esp_timer.h"
#include <atomic>
#include <string>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <cctype>

namespace net {
namespace {
Config current={"","","https://miss-minute-constellation-agent.vercel.app",""};
Config pending{},previous{};
Profiles saved{};
int64_t started=0;
bool testing=false,manage=false;
std::atomic<bool> badPassword{false},rolledBack{false},saveError{false};
std::atomic<unsigned> savedCount{0};
std::string choices;
std::atomic<bool> connected{false},station{false},updated{false};
bool initialized=false,clockStarted=false;
std::atomic<int> retries{0};
httpd_handle_t server;
char nonce[33];
constexpr const char *path="/api/turn";
// The whole list and pairing change in one NVS blob. A removed network
// cannot return from a stale copy of the active station credentials.
bool store(const Profiles &next){
    nvs_handle_t h;
    if(nvs_open("minute",NVS_READWRITE,&h)!=ESP_OK)return false;
    bool ok=nvs_set_blob(h,"profile",&next,sizeof(next))==ESP_OK && nvs_commit(h)==ESP_OK;
    if(ok){
        saved=next;
        savedCount=saved.count();
        // 0.4.1 also kept a secondary list. Never read it with the new format.
        if(nvs_erase_key(h,"networks")==ESP_OK)nvs_commit(h);
    }
    nvs_close(h);
    return ok;
}
bool remember(const Config &next,bool prefer){
    Profiles list=saved;
    strcpy(list.origin,next.origin);
    strcpy(list.token,next.token);
    if(*next.ssid && !list.put(next.ssid,next.pass,prefer))return false;
    return store(list);
}
void event(void*,esp_event_base_t base,int32_t id,void *data){
    if(base==IP_EVENT&&id==IP_EVENT_STA_GOT_IP&&station){
        badPassword=false;
        retries=0;connected=true;
        if(!clockStarted){
            esp_sntp_config_t c=ESP_NETIF_SNTP_DEFAULT_CONFIG("pool.ntp.org");
            clockStarted=esp_netif_sntp_init(&c)==ESP_OK;
        }
    }
    if(base==WIFI_EVENT&&id==WIFI_EVENT_STA_DISCONNECTED){
        connected=false;
        if(station.load()){
            int reason=static_cast<wifi_event_sta_disconnected_t*>(data)->reason;
            badPassword=reason==WIFI_REASON_AUTH_FAIL||reason==WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT||
                        reason==WIFI_REASON_HANDSHAKE_TIMEOUT;
            // The directed choice is valid for one association only.
            // Never strand a roaming badge on a departed radio.
            wifi_config_t retry{};
            if(esp_wifi_get_config(WIFI_IF_STA,&retry)==ESP_OK&&retry.sta.bssid_set){
                retry.sta.bssid_set=false;
                memset(retry.sta.bssid,0,sizeof(retry.sta.bssid));
                retry.sta.channel=0;
                esp_wifi_set_config(WIFI_IF_STA,&retry);
            }
            ++retries;
            esp_wifi_connect();
        }
    }
}
bool connect(){
    if(!configured())return true;
    wifi_config_t c={};
    memcpy(c.sta.ssid,current.ssid,strlen(current.ssid));
    memcpy(c.sta.password,current.pass,strlen(current.pass));
    // A saved SSID may be advertised by several radios. Do not stop at
    // the first matching channel when a stronger access point is available.
    c.sta.scan_method=WIFI_ALL_CHANNEL_SCAN;
    c.sta.sort_method=WIFI_CONNECT_AP_BY_SIGNAL;
    c.sta.threshold.authmode=WIFI_AUTH_WPA2_PSK;
    if(esp_wifi_set_mode(WIFI_MODE_STA)!=ESP_OK ||
       esp_wifi_set_config(WIFI_IF_STA,&c)!=ESP_OK ||esp_wifi_start()!=ESP_OK)return false;
    // Keep the 2.4 GHz station on one 20 MHz channel. No changes to the
    // access point, onboarding AP, or stored credentials.
    esp_wifi_set_bandwidth(WIFI_IF_STA,WIFI_BW_HT20);
    // Driver sorting alone selected a -86 dBm AP on cold boot. Scan the
    // requested SSID explicitly, with a second look for weak results.
    // The RAM-only hint never changes a saved profile or its security floor.
    wifi_scan_config_t scan{};
    scan.ssid=c.sta.ssid;
    scan.show_hidden=true;
    for(int pass=0;pass<2;pass++){
        wifi_ap_record_t records[6]{};
        uint16_t count=6;
        if(esp_wifi_scan_start(&scan,true)!=ESP_OK)break;
        if(esp_wifi_scan_get_ap_records(&count,records)!=ESP_OK){
            esp_wifi_clear_ap_list();
            break;
        }
        if(!count)break;
        const wifi_ap_record_t *best=nullptr;
        for(unsigned i=0;i<count;i++){
            const auto &ap=records[i];
            if(strcmp(reinterpret_cast<const char*>(ap.ssid),current.ssid)||
               (ap.authmode!=WIFI_AUTH_WPA2_PSK&&ap.authmode!=WIFI_AUTH_WPA_WPA2_PSK&&
                ap.authmode!=WIFI_AUTH_WPA3_PSK&&ap.authmode!=WIFI_AUTH_WPA2_WPA3_PSK))continue;
            if(ap.rssi>=-78&&(!best||ap.rssi>best->rssi))best=&ap;
        }
        if(best){
            memcpy(c.sta.bssid,best->bssid,sizeof(c.sta.bssid));
            c.sta.bssid_set=true;
            c.sta.channel=best->primary;
            if(esp_wifi_set_config(WIFI_IF_STA,&c)!=ESP_OK)return false;
            break;
        }
    }
    started=esp_timer_get_time();retries=0;badPassword=false;station=true;
    if(esp_wifi_connect()==ESP_OK)return true;
    station=false;
    return false;
}
void stop_wifi(){
    station=false;
    connected=false;
    esp_wifi_stop();
}
void headers(httpd_req_t*r){
    httpd_resp_set_hdr(r,"Cache-Control","no-store");
    httpd_resp_set_hdr(r,"Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
}
void scan(){
    choices.clear();
    if(esp_wifi_set_mode(WIFI_MODE_STA)!=ESP_OK||esp_wifi_start()!=ESP_OK)return;
    wifi_scan_config_t cfg={};
    cfg.scan_time.active.max=115;
    wifi_ap_record_t ap[16]={};
    uint16_t count=16;
    if(esp_wifi_scan_start(&cfg,true)==ESP_OK&&esp_wifi_scan_get_ap_records(&count,ap)==ESP_OK){
        for(int i=0;i<count;i++){
            const char *name=(const char*)ap[i].ssid;
            if(!*name || (ap[i].authmode!=WIFI_AUTH_WPA2_PSK && ap[i].authmode!=WIFI_AUTH_WPA_WPA2_PSK &&
               ap[i].authmode!=WIFI_AUTH_WPA2_WPA3_PSK && ap[i].authmode!=WIFI_AUTH_WPA3_PSK))continue;
            std::string opt="<option value=\""+escape(name)+"\">";
            if(choices.find(opt)==std::string::npos)choices+=opt+escape(name)+"</option>";
        }
    }
    esp_wifi_stop();
}
esp_err_t page(httpd_req_t*r){
    headers(r);
    httpd_resp_set_type(r,"text/html; charset=utf-8");
    std::string html=phone_page(saved,choices,nonce,current.ssid);
    return httpd_resp_send(r,html.c_str(),html.size());
}
esp_err_t save(httpd_req_t*r){
    headers(r);
    auto invalid=[&](){return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"Check the network, WPA2 password, HTTPS Vercel origin and assistant token.");};
    char form[1400]={};
    if(updated||!r->content_len||r->content_len>=sizeof(form))return invalid();
    unsigned got=0;
    while(got<r->content_len){
        int n=httpd_req_recv(r,form+got,r->content_len-got);
        if(n<=0)return invalid();
        got+=n;
    }
    Config next{};
    const auto action=parse_setup(form,nonce,saved,next);
    if(action==Edit::Invalid)return invalid();
    if(action==Edit::Full)return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"All six slots are in use. Forget a network first.");
    const char *result="Connecting. Check the Wi-Fi icon on the badge. Swipe and open Debug for details.";
    manage=action!=Edit::Join;
    if(manage){
        Profiles list=saved;
        if(!edit_profiles(list,action,next))return invalid();
        if(!store(list))return httpd_resp_send_err(r,HTTPD_500_INTERNAL_SERVER_ERROR,"Could not save this change.");
        pending=saved.select(current.ssid);
        result=action==Edit::Forget?"Network forgotten. Your assistant pairing is unchanged.":
               action==Edit::Password?"Password updated. The badge will use it on the next connection.":
               "Network saved. The badge can use it when in range.";
    }else pending=next;
    auto rc=httpd_resp_sendstr(r,result);
    updated=true;
    return rc;
}
}
#ifdef MINUTE_GATE_D
#include "identity.h"
const char *host(){return "miss-minute-gate-d.vercel.app";}
const char *token(){return GATE_D_TOKEN;}
#else
const char *host(){return current.origin+8;}
const char *token(){
    return valid_origin(current.origin) && valid_token(current.token)?current.token:nullptr;
}
#endif
unsigned count(){return savedCount.load();}
bool known(const char *ssid){return !server && saved.find(ssid)>=0;}
bool configured(){return current.ssid[0]&&current.token[0];}
bool joined(){return connected.load();}
int saved_state(){return testing?0:rolledBack||saveError?2:connected?1:0;}
bool ready(){return connected && time(nullptr)>1735689600;}
const char *state(){
    if(!initialized)return "Wi-Fi error";
    if(saveError)return "Storage error";
    if(rolledBack)return connected?"Previous Wi-Fi":"Join failed";
    if(!configured())return "Wi-Fi not set";
    if(badPassword)return "Check password";
    if(connected)return "Wi-Fi connected";
    if(station&&retries.load()<2)return "Joining Wi-Fi";
    return "Wi-Fi disconnected";
}
bool init(){
    if(nvs_flash_init()!=ESP_OK)return false;
    nvs_handle_t h;
    if(nvs_open("minute",NVS_READONLY,&h)==ESP_OK){
        size_t bytes=0;
        if(nvs_get_blob(h,"profile",nullptr,&bytes)==ESP_OK){
            if(bytes==sizeof(Profiles)){
                Profiles data{};
                if(nvs_get_blob(h,"profile",&data,&bytes)==ESP_OK && data.valid() &&
                   valid_origin(data.origin)&&valid_token(data.token))saved=data;
            }else if(bytes==sizeof(Config)){
                Config data{};
                if(nvs_get_blob(h,"profile",&data,&bytes)==ESP_OK && !data.origin[120]&&!data.ssid[32]&&
                   !data.pass[64]&&!data.token[160]&&valid_origin(data.origin)&&valid_token(data.token)){
                    Network legacy[3]{};
                    bytes=sizeof(legacy);
                    if(nvs_get_blob(h,"networks",legacy,&bytes)!=ESP_OK||bytes!=sizeof(legacy))memset(legacy,0,sizeof(legacy));
                    saved=Profiles::migrate(data,legacy);
                }
            }
        }
        nvs_close(h);
        if(*saved.origin)current=saved.select();
    }
    if(!*saved.origin)strcpy(saved.origin,current.origin);
    savedCount=saved.count();
    if(esp_netif_init()!=ESP_OK||esp_event_loop_create_default()!=ESP_OK)return false;
    if(!esp_netif_create_default_wifi_sta()||!esp_netif_create_default_wifi_ap())return false;
    wifi_init_config_t cfg=WIFI_INIT_CONFIG_DEFAULT();
    cfg.nvs_enable=0;
    if(esp_wifi_init(&cfg)!=ESP_OK||esp_wifi_set_storage(WIFI_STORAGE_RAM)!=ESP_OK)return false;
    if(esp_event_handler_register(WIFI_EVENT,WIFI_EVENT_STA_DISCONNECTED,event,nullptr)!=ESP_OK||
       esp_event_handler_register(IP_EVENT,IP_EVENT_STA_GOT_IP,event,nullptr)!=ESP_OK)return false;
    initialized=true;
    return true;
}
void startStation(){if(initialized)connect();}
void suspend(){stop_wifi();}
// Authenticate the badge before releasing a password. Offline enrollment
// has a separate encryption key and never replaces an existing password.
static uint8_t challengeBytes[12];
static char requested[33];
static int64_t validUntil=0;
bool canSleep(){return initialized&&!server&&!testing&&esp_timer_get_time()>=validUntil;}
static bool keepOnly=false;
static bool derive(const uint8_t *data,size_t len,uint8_t *out){
    return mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256),
        (const uint8_t*)current.token,strlen(current.token),data,len,out)==0;
}
bool challenge(const char *ssid,uint8_t *proof,bool keep){
    validUntil=0;
    if(server||testing||!token()||!*ssid||strlen(ssid)>32)return false;
    if(saved.find(ssid)<0&&saved.count()==Profiles::limit)return false;
    keepOnly=keep;
    if(keep && saved.find(ssid)>=0)return false;
    bool found=keep;
    if(keep && station){
        esp_fill_random(challengeBytes,sizeof(challengeBytes));
    }else{
        stop_wifi();
        if(esp_wifi_set_mode(WIFI_MODE_STA)!=ESP_OK || esp_wifi_start()!=ESP_OK){
            connect();
            return false;
        }
        if(!keep){
            wifi_scan_config_t cfg={};
            cfg.ssid=(uint8_t*)ssid;
            wifi_ap_record_t records[8]={};
            uint16_t n=8;
            if(esp_wifi_scan_start(&cfg,true)==ESP_OK && esp_wifi_scan_get_ap_records(&n,records)==ESP_OK){
                for(unsigned i=0;i<n;++i)
                    if(!strcmp(ssid,(char*)records[i].ssid)&&records[i].authmode>=WIFI_AUTH_WPA2_PSK)found=true;
            }
        }
        esp_fill_random(challengeBytes,sizeof(challengeBytes));
        stop_wifi();
        connect();
    }
    if(!found)return false;
    strcpy(requested,ssid);
    memcpy(proof,challengeBytes,12);
    validUntil=esp_timer_get_time()+120000000;
    return derive(challengeBytes,12,proof+12);
}
bool provision(const uint8_t *sealed){
    if(server||testing||!token()||esp_timer_get_time()>=validUntil)return false;
    validUntil=0;
    uint8_t key[32],pass[64]={};
    const char *context=keepOnly?"miss-minute/usb-save/v1":"miss-minute/usb-wifi/v1";
    if(!derive((const uint8_t*)context,strlen(context),key))return false;
    mbedtls_gcm_context g;
    mbedtls_gcm_init(&g);
    bool ok=mbedtls_gcm_setkey(&g,MBEDTLS_CIPHER_ID_AES,key,256)==0 &&
        mbedtls_gcm_auth_decrypt(&g,64,challengeBytes,12,(const uint8_t*)requested,strlen(requested),
            sealed+64,16,sealed,pass)==0 && !pass[63] && strlen((const char*)pass)>=8;
    mbedtls_gcm_free(&g);
    mbedtls_platform_zeroize(key,sizeof(key));
    if(ok && keepOnly){
        Profiles list=saved;
        ok=list.put(requested,(const char*)pass) && store(list);
        if(ok && !configured()){current=saved.select();connect();}
    }else if(ok){
        stop_wifi();
        previous=current;
        strcpy(current.ssid,requested);
        memcpy(current.pass,pass,sizeof(pass));
        testing=true;rolledBack=false;saveError=false;
        started=esp_timer_get_time();
        connect();
    }
    mbedtls_platform_zeroize(pass,sizeof(pass));
    return ok;
}
bool pair(const char *token){
    if(!initialized||!valid_token(token)||server||*current.token)return false;
    Config next=current;
    strcpy(next.token,token);
    if(!remember(next,false))return false;
    current=next;
    return true;
}
bool start_setup(char *panel,unsigned len){
    if(!initialized||server)return false;
    validUntil=0;
    if(testing){current=previous;previous={};pending={};testing=false;}
    manage=false;
    stop_wifi();
    updated=false;rolledBack=false;saveError=false;
    scan();
    wifi_config_t ap={};
    strcpy((char*)ap.ap.ssid,"Miss-Minute");
    ap.ap.max_connection=1;
    ap.ap.channel=6;ap.ap.authmode=WIFI_AUTH_WPA2_PSK;
    const char chars[]="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    for(int i=0;i<12;i++)ap.ap.password[i]=chars[esp_random()%32];
    snprintf(nonce,sizeof(nonce),"%08lx%08lx%08lx%08lx",(unsigned long)esp_random(),(unsigned long)esp_random(),(unsigned long)esp_random(),(unsigned long)esp_random());
    if(esp_wifi_set_mode(WIFI_MODE_AP)!=ESP_OK||esp_wifi_set_config(WIFI_IF_AP,&ap)!=ESP_OK||esp_wifi_start()!=ESP_OK)return false;
    httpd_config_t cfg=HTTPD_DEFAULT_CONFIG();
    cfg.stack_size=16384;
    if(httpd_start(&server,&cfg)!=ESP_OK)return false;
    httpd_uri_t home={}; home.uri="/";home.method=HTTP_GET;home.handler=page;
    httpd_uri_t post={}; post.uri="/save";post.method=HTTP_POST;post.handler=save;
    if(httpd_register_uri_handler(server,&home)!=ESP_OK||httpd_register_uri_handler(server,&post)!=ESP_OK)return false;
    snprintf(panel,len,"%s",ap.ap.password);
    return true;
}
bool has_update(){return updated;}
void stop_setup(){
    if(server){httpd_stop(server);server=nullptr;}
    stop_wifi();
    if(updated){
        if(!manage)previous=current;
        current=pending;pending={};
        testing=!manage;
        started=esp_timer_get_time();
    }
    updated=false;
    connect();
}
bool network_name(char *name,unsigned len){
    wifi_ap_record_t ap{};
    if(esp_wifi_sta_get_ap_info(&ap)!=ESP_OK)return false;
    snprintf(name,len,"%.20s",ap.ssid);
    return true;
}
void poll(){
    if(server||!initialized)return;
    if(connected){
        if(testing){
            if(!remember(current,true))saveError=true;
            previous={};pending={};testing=false;
        }
        started=esp_timer_get_time();
        return;
    }
    if(!configured())return;
    const auto elapsed=esp_timer_get_time()-started;
    // Allow DHCP to finish. Move on faster when an AP is missing or refuses us.
    if(elapsed<18000000 && (testing||elapsed<3000000||retries<2))return;
    if(testing){
        stop_wifi();
        current=previous;previous={};pending={};
        testing=false;rolledBack=true;
        connect();
        return;
    }
    started=esp_timer_get_time();
    if(saved.count()>1){
        stop_wifi();
        current=saved.following(current.ssid);
        connect();
    }else if(!station)connect();
}
int turn(int16_t *audio,unsigned samples,unsigned capacity){
#ifdef MINUTE_GATE_D
    return -1;
#endif
    if(!ready())return -1;
    char url[150],auth[180];
    snprintf(url,sizeof(url),"%s%s",current.origin,path);
    snprintf(auth,sizeof(auth),"Bearer %s",current.token);
    esp_http_client_config_t cfg={};
    cfg.url=url;cfg.crt_bundle_attach=esp_crt_bundle_attach;
    cfg.method=HTTP_METHOD_POST;cfg.timeout_ms=45000;
    bool binary=false;
    cfg.user_data=&binary;
    cfg.event_handler=[](esp_http_client_event_t *e)->esp_err_t{
        if(e->event_id==HTTP_EVENT_ON_HEADER && e->header_key && e->header_value &&
           !strcasecmp(e->header_key,"Content-Type"))
            *static_cast<bool*>(e->user_data)=!strncasecmp(e->header_value,"application/octet-stream",24);
        return ESP_OK;
    };
    cfg.disable_auto_redirect=true;
    auto client=esp_http_client_init(&cfg);
    if(!client)return -2;
    auto finish=[&](int result){esp_http_client_close(client);esp_http_client_cleanup(client);return result;};
    esp_http_client_set_header(client,"Authorization",auth);
    esp_http_client_set_header(client,"Content-Type","application/octet-stream");
    if(esp_http_client_open(client,2*samples)!=ESP_OK)return finish(-2);
    char *buf=(char*)audio;
    for(unsigned sent=0;sent<2*samples;){
        int n=esp_http_client_write(client,buf+sent,2*samples-sent);
        if(n<=0)return finish(-2);
        sent+=n;
    }
    auto size=esp_http_client_fetch_headers(client);
    int status=esp_http_client_get_status_code(client);
    if(status!=200)return finish(status>0?-status:-2);
    if(!binary || size<0 || size>capacity*2)return finish(-3);
    int total=0;
    while(total<int(capacity*2)){
        int n=esp_http_client_read(client,buf+total,capacity*2-total);
        if(n<0)return finish(-3);
        if(!n)break;
        total+=n;
    }
    if(!total||total%2||!esp_http_client_is_complete_data_received(client))return finish(-3);
    return finish(total/2);
}
}
