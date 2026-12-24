"""Install the private tailnet handoff worker on the designated agent host."""
import argparse
import io
from pathlib import Path
import subprocess
import tarfile

DEST='amplifier-srv-01'
SSH=['ssh','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes',DEST]
ROOT=Path(__file__).resolve().parents[1]
PRIVATE=ROOT/'.private'
def bundle():
    badge=(PRIVATE/'badge.token').read_bytes().strip()
    worker=(PRIVATE/'wrath.token').read_bytes().strip()
    if badge.split(b'.')[2]!=worker.split(b'.')[2] or not worker.startswith(b'mma1.worker-wrath.'):
        raise ValueError('Mismatched worker')
    session=PRIVATE/('wrath-'+worker.split(b'.')[2].decode()+'.session')
    files={'.private/wrath.token':worker}
    if session.exists():files['.private/import-session']=session.read_bytes()
    for path in ['scripts/wrath.py','scripts/paired_acp.py','scripts/huddle_delivery.py','constellation/enroll_huddles.py','constellation/directory.py','home/miss-minute-constellation.service']:
        files[path]=(ROOT/path).read_bytes()
    out=io.BytesIO()
    with tarfile.open(fileobj=out,mode='w:gz') as archive:
        for path,data in files.items():
            entry=tarfile.TarInfo(path)
            entry.mode=0o600
            entry.size=len(data)
            archive.addfile(entry,io.BytesIO(data))
    return out.getvalue()

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    subprocess.run(SSH+['''set -eu
umask 077
if systemctl --user is-active --quiet miss-minute-wrath.service ||
   systemctl --user is-enabled --quiet miss-minute-wrath.service; then
    echo 'Retire the legacy listener before installing the Constellation worker.' >&2
    exit 1
fi
mkdir -p "$HOME/.local/share/miss-minute-constellation-agent"
cd "$HOME/.local/share/miss-minute-constellation-agent"
tar -xzf -
python3 - <<'CHECK'
from pathlib import Path
import re
p=Path('.private')
workspace=(p/'wrath.token').read_text().split('.')[2]
assert re.fullmatch('[a-f0-9]{32}',workspace)
binding=p/('wrath-'+workspace+'.session')
source=p/'import-session'
if source.exists():
    if binding.exists() and binding.read_bytes()!=source.read_bytes():raise ValueError('Different active session')
    source.replace(binding)
CHECK
python3 -m py_compile scripts/wrath.py
mkdir -p "$HOME/.config/systemd/user"
install -m 600 home/miss-minute-constellation.service "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable miss-minute-constellation.service
systemctl --user restart miss-minute-constellation.service
sleep 2
systemctl --user is-active miss-minute-constellation.service
'''],input=bundle(),check=True)
if __name__=='__main__':main()
