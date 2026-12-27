#!/bin/sh
set -eu
cd "$(dirname "$0")/../firmware"
if [ ! -f dependencies.lock ]; then
  python3 - <<'PY'
import json
from pathlib import Path
lock=Path('dependencies.lock.template').read_text()
for driver in ['waveshare__pcf85063a','waveshare__qmi8658']:
    relative='components/'+driver
    lock=lock.replace('path: '+relative,'path: '+json.dumps(str(Path(relative).resolve())))
Path('dependencies.lock').write_text(lock)
PY
fi
docker run --rm -e MINUTE_RESPONSE_SCOPE=1 -e MINUTE_AUTO_LIVE="${MINUTE_AUTO_LIVE:-0}" -v "$PWD:$PWD" -w "$PWD" "${MINUTE_IDF_IMAGE:-espressif/idf:v5.5.4}" idf.py reconfigure build
