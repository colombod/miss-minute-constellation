#!/bin/sh
# Use a clean, network-isolated Linux container. No real grant or model call.
set -eu
umask 077
export HOME=/tmp/owner USER=nobody LOGNAME=nobody
mkdir "$HOME" "$HOME/obs" "$HOME/obs/bin"
cp /dist/agent-observatory "$HOME/obs/bin/"
obs="$HOME/obs/bin/agent-observatory"
python3 -c 'import secrets;print(secrets.token_urlsafe(32))' > "$HOME/password"
"$obs" --home "$HOME/obs" init --owner nobody --bind 127.0.0.1 --local-only --auth-mode local-password --password-file "$HOME/password" > "$HOME/init.log"
"$obs" --home "$HOME/obs" serve > "$HOME/obs.log" 2>&1 &
n=0
until "$obs" --home "$HOME/obs" api GET endpoints > "$HOME/empty.json" 2>/dev/null; do
    n=$((n+1))
    if [ "$n" -gt 50 ]; then echo "Observatory did not start"; exit 1; fi
    sleep .2
done
python3 -c 'import json,sys; assert not json.load(open(sys.argv[1]))["endpoints"]' "$HOME/empty.json"
python3 -c 'print("mma1.profile."+"1"*32+".2000000000."+"a"*86)' > "$HOME/fixture.token"
install_agent() {
    python3 -B /src/install.py --observatory "$HOME/obs" --install --binary /dist/agent-instance --token "$HOME/fixture.token" --standalone
}
install_agent
if install_agent >"$HOME/retry.log" 2>&1; then echo 'Unexpected overwrite'; exit 1; fi
grep -q 'Existing test installation or registration' "$HOME/retry.log"
python3 -B /src/install.py --observatory "$HOME/obs" --verify
echo 'PASS clean installation, independent inspection, ACP negotiation and overwrite refusal'
python3 -B /src/manage.py --observatory "$HOME/obs" --discover
python3 -B /src/manage.py --observatory "$HOME/obs" --revert_discovery
python3 -B /src/manage.py --observatory "$HOME/obs" --upgrade
python3 -B /src/manage.py --observatory "$HOME/obs" --check
python3 -B /src/manage.py --observatory "$HOME/obs" --refresh
PYTHONPATH=/src python3 -B /checks/roster.py "$HOME/obs"
python3 -B /src/manage.py --observatory "$HOME/obs" --rollback
python3 -B /src/manage.py --observatory "$HOME/obs" --upgrade
python3 -B /src/persona.py --observatory "$HOME/obs"
PYTHONPATH=/src python3 -B /checks/memory_check.py
