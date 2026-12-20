"""Generate one private memory binding offline on the pairing machine."""
import argparse
import hmac
import json
import os
from pathlib import Path
import uuid

from issue import issue


def bind(token, instance):
    # Reuse the local issuer's workspace signature verification. No grant is exported.
    issue(token.resolve().parent, token, 'directory', 1)
    raw = token.read_text().strip()
    return dict(instance=str(uuid.UUID(instance)), workspace=raw.split('.')[2],
                key=hmac.digest(raw.encode(), b'miss-minute/native-memory/v1', 'sha256').hex())


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('token', type=Path)
    parser.add_argument('instance')
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    binding = bind(args.token, args.instance)
    with args.output.open('x') as out:
        json.dump(binding, out)
