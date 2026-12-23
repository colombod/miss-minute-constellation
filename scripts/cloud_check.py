"""Integration test against a private deployment with disposable test workspaces."""
import http.client,json,time
from pathlib import Path
base=Path('.private')
def call(token,method='GET',audio=b''):
    client=http.client.HTTPSConnection('miss-minute-constellation-agent.vercel.app',timeout=48)
    headers={'Authorization':'Bearer '+token,'Content-Type':'application/octet-stream'}
    client.request(method,'/api/turn',audio,headers)
    res=client.getresponse()
    data=res.read()
    client.close()
    print(method,res.status,len(data),res.getheader('X-Minute-Turns'),flush=True)
    return res.status,data
if __name__=='__main__':
    a,b=[(base/(name+'.token')).read_text().strip() for name in ['test-a','test-b']]
    assert call('invalid')[0]==401
    assert call(a[:-5]+'!!!!!')[0]==401
    for token in [a,b]:assert call(token,'DELETE')[0]==204
    for i in [1,2]:
        status,pcm=call(a,'POST',(base/f'turn{i}.pcm').read_bytes())
        assert status==200 and len(pcm)>10000
        assert json.loads(call(a)[1])['turns']==i
        assert json.loads(call(b)[1])['turns']==0
        time.sleep(2)
    assert call(a,'DELETE')[0]==204
    assert json.loads(call(a)[1])['turns']==0
    print('Isolated workspaces verified')
