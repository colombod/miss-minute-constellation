"""Generate a disposable, staged-only wearable with USB-gated microphone frames."""
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]


def prepare(folder, host):
    if not re.fullmatch(r'miss-minute-agent-[a-z0-9]{9}-wintermute-team\.vercel\.app', host):
        raise ValueError('Expected one verified deployment')
    folder = folder.resolve()
    target = folder / 'firmware/main'
    if (folder/'.git').exists() or target.resolve() != target or folder == ROOT:
        raise ValueError('Requires a separate disposable source archive')
    for name in ('main.cpp','network.cpp','network.hpp','gateway.hpp','inbox.inc','duplex.inc','question.h'):
        f = target/name
        if f.is_symlink() or f.stat().st_nlink != 1 or f.read_bytes() != (ROOT/'firmware/main'/name).read_bytes():
            raise ValueError('Use an unmodified source archive')
    def edit(name, before, after):
        path = target/name
        s = path.read_text()
        if s.count(before) != 1:
            raise ValueError('Fixture context changed in '+name)
        path.write_text(s.replace(before, after))

    net = (target/'network.cpp').read_text()
    edit('network.cpp', net[net.index('#ifdef MINUTE_GATE_D\n#include "identity.h"'):net.index('unsigned count(){')], '''
static char benchToken[137]{};
const char *host(){return "'''+host+'''";}
const char *token(){return benchToken[0]?benchToken:nullptr;}
bool arm(const char *token){
    if(benchToken[0]||strlen(token)!=136||strncmp(token,"mma1.miss-minute.",17))return false;
    memcpy(benchToken,token,137);
    return true;
}
''')
    edit('network.hpp','namespace net {','namespace net {\nbool arm(const char *);')
    edit('gateway.hpp','class Gateway {', '''static char proofCookie[3072]{};
class Gateway {''')
    edit('gateway.hpp','        if(esp_transport_ws_set_auth(ws,auth)!=ESP_OK ||',r'''        static char staged[3550];
        if(!proofCookie[0])return "Not armed";
        snprintf(staged,sizeof(staged),"%sCookie: %s\r\n",check?"X-Minute-Check: 1\r\n":headers,proofCookie);
        if(esp_transport_ws_set_auth(ws,auth)!=ESP_OK ||''')
    edit('gateway.hpp',r'esp_transport_ws_set_headers(ws,check?"X-Minute-Check: 1\r\n":headers)',
         'esp_transport_ws_set_headers(ws,staged)')
    # The historical question fixture exercises PCM delivery followed by an answer window.
    edit('inbox.inc','offerLive=autoMic;', 'offerLive=false;')
    edit('inbox.inc','        cfg.url=url;', '        cfg.buffer_size_tx=4096;cfg.url=url;')
    edit('inbox.inc','        esp_http_client_set_header(c,"Authorization",auth);','''        esp_http_client_set_header(c,"Cookie",proofCookie);
        esp_http_client_set_header(c,"Authorization",auth);''')
    edit('inbox.inc','                if(heard){',r'''                proofItem=0;
                if(heard&&proofEvent&&unsigned(result)<=proofCapacity/2){
                    memcpy(proofEvent,pcm,result*2);
                    proofItem=result;
                }
                message("MMA1 HEARD %u %u %u\n",heard,event,question);
                if(heard){''')
    edit('inbox.inc','            }else{\n                ++polls;',r'''            }else{
                message("MMA1 POLL %u %u %u\n",unsigned(-result),ack,event);
                ++polls;''')
    edit('main.cpp','void touch(lv_event_t *e){','void touch(lv_event_t *e){return;')
    edit('main.cpp','    load_settings();','    volume.store(80);autoMic=false;')
    edit('main.cpp','#include "duplex.inc"', '''static unsigned proofArmed=0,proofCalls=0,proofWindows=0;
static constexpr unsigned proofCapacity=24*24000;
static int16_t *proofAudio=nullptr;
static unsigned proofSamples=0,proofItem=0;
static int16_t *proofEvent=nullptr;
#include "duplex.inc"''')
    edit('duplex.inc','                    size_t bytes=0;\n                    if(bsp_audio_voice_write(stereo,sizeof(stereo),&bytes,100)!=ESP_OK||\n                       bytes!=sizeof(stereo)){failed=true;return;}', '''                    size_t bytes=0;
                    if(bsp_audio_voice_write(stereo,sizeof(stereo),&bytes,100)!=ESP_OK||
                       bytes!=sizeof(stereo)){failed=true;return;}
                    if(proofAudio&&out.seq&&proofSamples+fd::frame<=proofCapacity){
                        for(unsigned k=0;k<fd::frame;++k)proofAudio[proofSamples++]=int16_t(stereo[k*2]>>16);
                    }''')
    edit('duplex.inc','    while(good&&!endLive&&now()-start<deadline){',r'''    unsigned window=0,frames=0;
    proofSamples=0;
    message("MMA1 CALL %u\n",good);
    while(good&&!endLive&&now()-start<deadline){''')
    edit('duplex.inc','            if(g->repairError||!g->frame(stop,mono,packet)){',r'''            // Only these physical 20 ms frames may cross the network.
            char ch=0;
            if(usb_serial_jtag_read_bytes(&ch,1,0)==1){
                if(ch=='!')break;
                if(ch=='^'&&!frames&&proofWindows<8&&now()-proofArmed<480000){
                    frames=190;window=now();++proofWindows;
                    message("MMA1 WINDOW %u\n",proofWindows);
                }
            }
            if(frames&&now()-window<3800)--frames;
            else {frames=0;memset(mono,0,sizeof(mono));}
            if(g->repairError||!g->frame(stop,mono,packet)){''')
    edit('duplex.inc','    if(!d.finish())good=false;',r'''    if(!d.finish())good=false;
    message("MMA1 AUDIO %u %u %u\n",proofSamples,d.submitted,proofWindows);''')
    main=(target/'main.cpp').read_text()
    start=main.index('void voice(void*)')
    cut=main.index('        bool measure=cmd==Action::Measure;',start)
    driver=r'''void voice(void*){
    proofEvent=static_cast<int16_t*>(heap_caps_malloc(proofCapacity,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT));
    proofAudio=static_cast<int16_t*>(heap_caps_malloc(proofCapacity*2,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT));
    for(;;){
        show(Mood::Idle);
        busy=false;
        while(!ulTaskNotifyTake(pdTRUE,pdMS_TO_TICKS(80))){
            net::poll();
            if(proofArmed&&now()-proofArmed<480000)inbox.poll();
            char first,cmd[128];
            if(usb_serial_jtag_read_bytes(&first,1,0)!=1||first!='P'||!line(cmd,sizeof(cmd),500))continue;
            if(!strcmp(cmd,"ING"))message("MMA1 READY %08x 1\n",boot);
            if(!strcmp(cmd,"NET"))message("MMA1 NET %u %u %u\n",unsigned(net::configured()),unsigned(net::ready()),unsigned(useGateway()));
            if(!strcmp(cmd,"VOL"))message("MMA1 VOLUME %u\n",unsigned(volume.load()));
            if(!strcmp(cmd,"POLL")){inbox.next=0;message("MMA1 FETCH\n");}
            if(!strcmp(cmd,"ITEM")){
                message("MMA1 BYTES %u\n",proofItem*2);
                if(proofItem)sendBytes(proofEvent,proofItem*2);
            }
            if(!strcmp(cmd,"READ")){
                message("MMA1 BYTES %u\n",proofSamples*2);
                if(proofSamples)sendBytes(proofAudio,proofSamples*2);
            }
            unsigned id=0;
            if(sscanf(cmd,"ARM %x",&id)==1&&id==boot&&!proofArmed&&proofAudio&&net::ready()){
                char token[148]{};
                bool ok=line(token,sizeof(token),3000)&&line(proofCookie,sizeof(proofCookie),5000)&&
                        !strncmp(proofCookie,"_vercel_jwt=",12)&&net::arm(token);
                memset(token,0,sizeof(token));
                if(ok){
                    autoMic=true;
                    proofArmed=now();
                    inbox.next=0;
                }
                message("MMA1 ARMED %u\n",ok);
            }
            if(!strcmp(cmd,"TALK")&&proofArmed&&now()-proofArmed<480000)trigger(Action::Talk);
        }
        const auto cmd=action.exchange(Action::None);
        if(!proofArmed||now()-proofArmed>=480000||proofCalls>=5)continue;
        ++proofCalls;
        message("MMA1 START %u %u\n",proofCalls,cmd==Action::Answer);
'''
    edit('main.cpp', main[start:cut],driver)
    edit('main.cpp', 'answering?30000:CallPolicy::limitMs','30000')
    edit('main.cpp', '            inbox.next=now()+(incoming?Inbox::pollMs:2200);',r'''            message("MMA1 ENDED %u\n",!problem);
            inbox.next=now()+2200;''')
    main=(target/'main.cpp').read_text()
    a=main.index('        if(liveArmed){',main.index('void voice(void*)'))
    b=main.index('\n    }\n}\n}\nextern "C" void app_main()',a)
    edit('main.cpp',main[a:b],'        continue;')


def replay_inputs(folder, paths):
    """Replace the gated microphone branch with bounded, scripted PCM on a test build."""
    import struct

    folder = folder.resolve() / 'firmware/main'
    samples = []
    for path in paths:
        data = path.read_bytes()
        if not data or len(data) % 2 or len(data) > 160 * 960:
            raise ValueError('Expected at most 3.2 seconds of signed 16-bit mono 24 kHz PCM')
        data = bytes(960 * 10) + data + bytes(960 * 180 - len(data))
        samples.append('{' + ','.join(map(str, struct.unpack('<91200h', data))) + '}')
    header = folder / 'proof_samples.inc'
    with header.open('x') as out:
        out.write('static const int16_t spoken[2][91200]={' + ','.join(samples) + '};\n')
    p = folder / 'duplex.inc'
    s = p.read_text()
    a = s.index('            // Only these physical')
    b = s.index('            if(g->repairError||!g->frame', a)
    s = s[:a] + r'''            // Overwrite every sample before encoding, even outside replay.
            memset(mono,0,sizeof(mono));
            char ch=0;
            if(usb_serial_jtag_read_bytes(&ch,1,0)==1){
                if(ch=='!')break;
                if((ch=='A'||ch=='C')&&!frames&&proofWindows<8&&now()-proofArmed<480000){
                    frames=190;window=(ch=='C');++proofWindows;
                    message("MMA1 REPLAY %u %u\n",proofWindows,window);
                }
            }
            if(frames){
                memcpy(mono,spoken[window]+(190-frames)*480,sizeof(mono));
                --frames;
            }
''' + s[b:]
    p.write_text('#include "proof_samples.inc"\n' + s)


if __name__ == '__main__':
    if len(sys.argv) not in (3, 5):
        raise SystemExit('prepare.py ARCHIVE PROTECTED_HOST [ANSWER.pcm CONFIRM.pcm]')
    prepare(Path(sys.argv[1]), sys.argv[2])
    if len(sys.argv) == 5:
        replay_inputs(Path(sys.argv[1]), [Path(arg) for arg in sys.argv[3:]])
