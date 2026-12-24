"""Cross-check pairing-Mac output against the two gateway verifiers, offline."""
from base64 import urlsafe_b64encode
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import subprocess

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from issue import issue


def check():
    with TemporaryDirectory() as temp:
        path = Path(temp)
        issuer = Ed25519PrivateKey.generate()
        (path/'relay.pem').write_bytes(issuer.private_bytes(
            serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
        pem = issuer.public_key().public_bytes(
            serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo).decode()
        source = path/'synthetic.token'
        msg = 'mma1.miss-minute.' + '1'*32
        source.write_text(msg + '.' + urlsafe_b64encode(issuer.sign(msg.encode())).decode().rstrip('='))
        for name in ('SyntheticAgent', 'Fixture2'):
            grants = [pem, name, issue(path, source, name, 1), issue(path, source, 'profile', 1),
                      issue(path, source, 'directory', 1)]
            subprocess.run(['node', '--input-type=module', '-e', """
              import {readFileSync} from 'node:fs'
              import assert from 'node:assert/strict'
              const names=[]
              import {sender} from './lib/events.ts'
              import {profilePrincipal,workspace} from './lib/access.ts'
              import {endpoint} from './api/directory.ts'
              const [pem,name,event,credential,directory]=JSON.parse(readFileSync(0,'utf8'))
              const grant='Bearer '+credential
              assert.equal(profilePrincipal(grant,pem),'1'.repeat(32))
              assert.deepEqual(sender(event,pem,[...names, name]),{workspace:'1'.repeat(32),agent:name})
              assert.equal(sender(grant,pem,names),undefined)
              assert.equal(profilePrincipal(event,pem),null)
              const registry='Bearer '+directory
              for(const value of [grant,event,registry]) assert.equal(workspace(value,pem),null)
              assert.equal(profilePrincipal(registry,pem),null)
              assert.equal(sender(registry,pem,names),undefined)
              process.env.MINUTE_DIRECTORY='observatory'
              let snapshot
              const receive=endpoint(pem,id=>{
                assert.equal(id,'1'.repeat(32))
                return {load:async()=>({at:0}),save:async body=>{snapshot=body}}
              })
              const response=await receive(new Request('https://unit.invalid/',{method:'POST',
                headers:{authorization:registry,'content-type':'application/json'},
                body:JSON.stringify({roster:[name],outgoing:[],incoming:[name],quiet:'',at:Math.floor(Date.now()/1000)})}))
              assert.equal(response.status,204)
              assert.deepEqual(snapshot.incoming,[name])
            """], input=json.dumps(grants), text=True, cwd=Path(__file__).resolve().parents[1]/'backend', check=True)
    print('Synthetic directory, event and profile credentials matched their gateway scopes')


if __name__ == '__main__':
    check()
