"""Prepare a disposable, speaker-only checkout for the isolated Gate D service."""
from pathlib import Path
import sys

DRIVER = r'''void voice(void*){
    show(Mood::Idle);
    busy=false;
    bool armed=false;
    for(;;){
        net::poll();
        vTaskDelay(pdMS_TO_TICKS(40));
        if(armed){
            const int samples=inbox.phase==Inbox::Ready?inbox.result:0;
            inbox.poll();
            if(samples>0&&inbox.phase!=Inbox::Ready)
                message("MMA1 HEARD %u %u\n",unsigned(inbox.ack),unsigned(samples));
        }
        char first,cmd[170];
        if(usb_serial_jtag_read_bytes(&first,1,0)!=1||first!='P'||!line(cmd,sizeof(cmd),500))continue;
        if(!strcmp(cmd,"ING"))message("MMA1 READY %08x 1\n",boot);
        if(!strcmp(cmd,"NET"))message("MMA1 NET %u %u %u\n",
            unsigned(net::configured()),unsigned(net::ready()),unsigned(useGateway()));
        if(!strcmp(cmd,"VOL"))message("MMA1 VOLUME %u\n",unsigned(volume.load()));
        unsigned id=0,mode=0;
        if(!armed&&sscanf(cmd,"INBOX %x %u",&id,&mode)==2&&id==boot&&mode<=1&&net::ready()){
            char token[150]{};
            if(line(token,sizeof(token),3000)&&net::bench(token)){gatePause=mode;armed=true;}
            memset(token,0,sizeof(token));
            message("MMA1 ARMED %u\n",unsigned(armed));
        }
    }
}'''
ENDPOINT = '''static char guest[137]{};
const char *host(){return "miss-minute-gate-d.vercel.app";}
const char *token(){return guest[0]?guest:nullptr;}
bool bench(const char *s){
    if(guest[0]||strlen(s)!=136||strncmp(s,"mma1.miss-minute.",17))return false;
    memcpy(guest,s,137);
    return true;
}
'''


def prepare(folder):
    base = Path(__file__).resolve().parents[2]
    folder = folder.resolve()
    target = folder / 'firmware/main'
    if (folder/'.git').exists() or folder == base or target.resolve() != target:
        raise ValueError('Extract a fresh source archive to a separate directory')
    for name in ('main.cpp', 'network.cpp', 'network.hpp', 'inbox.inc'):
        p = target / name
        if p.is_symlink() or p.stat().st_nlink != 1 or p.read_bytes() != (base/'firmware/main'/name).read_bytes():
            raise ValueError('Expected unmodified copy of '+name)
    main = (target/'main.cpp').read_text()
    start = main.index('void voice(void*)')
    end = main.index('\n}\nextern "C" void app_main()', start)
    main = main[:start] + DRIVER + main[end:]
    for marker, replacement in [
        ('#ifdef MINUTE_GATE_D\nbool gatePause=false;', '#define MINUTE_GATE_D 1\n#ifdef MINUTE_GATE_D\nbool gatePause=false;'),
        ('#include "timing.inc"', '#undef MINUTE_GATE_D\n#include "timing.inc"'),
        ('void touch(lv_event_t *e){', 'void touch(lv_event_t *e){return;'),
        ('    load_settings();', '    volume.store(80);autoMic=false;'),
    ]:
        if main.count(marker) != 1:
            raise ValueError('Unexpected fixture boundary')
        main = main.replace(marker, replacement)
    net = (target/'network.cpp').read_text()
    net = net[:net.index('#ifdef MINUTE_GATE_D\n#include "identity.h"')] + ENDPOINT + net[net.index('unsigned count(){'):]
    header = (target/'network.hpp').read_text().replace('namespace net {','namespace net {\nbool bench(const char *);')
    for name, body in [('main.cpp', main), ('network.cpp', net), ('network.hpp', header)]:
        (target/name).write_text(body)


if __name__ == '__main__':
    prepare(Path(sys.argv[1]))
