"""One USB badge. Transfer only recordings initiated by a physical press."""
import argparse
from array import array
import http.client
import re
import sys
import time
import urllib.parse
import zlib
from pathlib import Path
import serial
from backup import PORT, check_port

BASE = Path(__file__).resolve().parents[1]
LOCAL = 'http://127.0.0.1:8787'
CLOUD = 'https://miss-minute-constellation-agent.vercel.app'
MAX_REPLY = 24 * 48000


def open_badge():
    check_port()
    uart = serial.Serial(port=None, baudrate=115200, timeout=.6, write_timeout=4, exclusive=True)
    uart.dtr = uart.rts = False
    uart.port = PORT
    uart.open()
    return uart


def credential():
    return (BASE/'.private/badge.token').read_text().strip()


def request_voice(base, audio):
    url = urllib.parse.urlsplit(base)
    if base == LOCAL:
        client = http.client.HTTPConnection('127.0.0.1', 8787, timeout=44)
    elif base == CLOUD:
        client = http.client.HTTPSConnection(url.hostname, timeout=44)
    else:
        raise ValueError('Expected the HTTPS deployment origin or local loopback')
    try:
        client.request('POST','/api/turn',audio,{'Authorization':'Bearer '+credential(), 'Content-Type':'application/octet-stream'})
        result = client.getresponse()
        if result.status != 200 or result.getheader('Content-Type','').split(';')[0] != 'application/octet-stream':
            raise RuntimeError(f'Voice service HTTP {result.status}')
        reply = result.read(MAX_REPLY+1)
        if not 0 < len(reply) <= MAX_REPLY or len(reply)%2:
            raise ValueError('Invalid reply length')
        return reply
    finally:
        client.close()


def handle(uart,line,respond):
    match=re.fullmatch(rb'MMA1 REC ([0-9a-f]{8}) ([0-9]{1,6}) ([0-9a-f]{8})',line)
    if not match:
        return False
    tag=match[1]
    size=int(match[2])
    if not 12000 <= size <= 576000 or size%2:
        return False
    uart.write(b'GET '+tag+b'\n')
    uart.timeout=12
    try:
        data=uart.read(size)
    finally:
        uart.timeout=.6
    try:
        if len(data)!=size or zlib.crc32(data)!=int(match[3],16):
            raise ValueError('Recording checksum')
        peak=max(map(abs,array('h',data)))
        print('Recording received, %.2f seconds, peak %d.'%(size/48000,peak),flush=True)
        reply=respond(data)
    except (ValueError,RuntimeError,OSError,http.client.HTTPException) as e:
        uart.write(b'FAIL '+tag+b'\n')
        print('Turn failed:',type(e).__name__,str(e) if isinstance(e,RuntimeError) else '',flush=True)
        return False
    return playback(uart,tag,reply)


def playback(uart,tag,reply,bytes_per_second=48000):
    if not 0<len(reply)<=MAX_REPLY or len(reply)%2:raise ValueError('Bad reply')
    uart.write(b'PLAY %s %d %08x\n'%(tag,len(reply),zlib.crc32(reply)))
    for offset in range(0,len(reply),4096):
        if uart.read_until(b'\n',96).strip()!=b'MMA1 NEXT %s %d'%(tag,offset):
            print('Playback transfer interrupted',flush=True)
            return False
        uart.write(reply[offset:offset+4096])
    print('Reply transferred, %.2f seconds.'%(len(reply)/bytes_per_second),flush=True)
    return True


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--origin',default=CLOUD,choices=(LOCAL,CLOUD))
    parser.add_argument('--pair',action='store_true',help='Install the initial badge token via USB')
    parser.add_argument('--speaker-test',type=Path,help='Play 24 kHz mono PCM16 without opening the microphone')
    parser.add_argument('--check',action='store_true',help='Only verify the running Miss Minute app and audio initialization')
    args=parser.parse_args()
    with open_badge() as uart:
        # A fresh boot may have hundreds of ROM/IDF lines pending.
        # On macOS opening USB can reset the badge. Drain boot traffic before
        # sending the first ping to avoid stale READY replies ahead of PAIR.
        time.sleep(2.6)
        uart.reset_input_buffer()
        deadline=time.monotonic()+12
        next_ping=0
        while time.monotonic()<deadline:
            if time.monotonic()>=next_ping:
                uart.write(b'PING\n')
                next_ping=time.monotonic()+1.5
            line=uart.read_until(b'\n',256).strip()
            if re.fullmatch(rb'MMA1 READY [0-9a-f]{8} 1',line):
                print(line.decode(),flush=True)
                break
        else:
            sys.exit('No Miss Minute ready response from the badge.')
        uart.write(b'PVOL\n')
        volume=uart.read_until(b'\n',160).strip()
        if re.fullmatch(rb'MMA1 VOLUME [0-9]{1,3}',volume):
            print(volume.decode(),flush=True)
            uart.write(b'PBATCH\n')
            if uart.read_until(b'\n',160).strip() not in (b'MMA1 LIVE 0',b''):
                sys.exit('Could not select push-to-talk mode.')
        if args.pair:
            uart.write(b'PAIR '+credential().encode()+b'\n')
            answer=uart.read_until(b'\n',160).strip()
            if answer!=b'MMA1 PAIRED 1':
                sys.exit('Slot already occupied or token rejected.' if answer==b'MMA1 PAIRED 0' else 'Missing pairing acknowledgment.')
            print('Workspace token stored.',flush=True)
        if args.speaker_test:
            uart.write(b'PTEST\n')
            match=re.fullmatch(rb'MMA1 TEST ([0-9a-f]{8})',uart.read_until(b'\n',160).strip())
            if not match or not playback(uart,match[1],args.speaker_test.read_bytes()):
                sys.exit('Badge playback transfer failed')
            deadline=time.monotonic()+28
            while time.monotonic()<deadline:
                status=uart.read_until(b'\n',160).strip()
                if status.startswith(b'MMA1 PLAYBACK '):print('Speaker opened.',flush=True)
                if status.startswith(b'MMA1 DONE '):
                    print('Speaker check completed I2S writes.',flush=True)
                    break
                if status.startswith(b'MMA1 TEST_FAILED'):sys.exit('Badge rejected speaker test')
            else:sys.exit('No speaker completion')
        if args.check:return
        print('Hold the screen to talk. Release to send.',flush=True)
        while True:
            line=uart.read_until(b'\n',160).strip()
            if line.startswith(b'MMA1 DONE '):
                print('Badge finished I2S playback.',flush=True)
            elif line.startswith((b'MMA1 TOUCH ',b'MMA1 CAPTURE ',b'MMA1 PLAYBACK ',b'MMA1 MIC_',b'MMA1 ERROR ')):
                print(line.decode('ascii','replace'),flush=True)
            elif line:
                handle(uart,line,lambda pcm: request_voice(args.origin,pcm))


if __name__=='__main__':
    try: main()
    except KeyboardInterrupt: pass
