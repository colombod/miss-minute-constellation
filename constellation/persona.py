"""Install Miss Minute's original voice-assistant profile using native Instance controls."""
import argparse
import json
import os
from pathlib import Path
import tempfile

from install import HOME, instance
from manage import endpoint, operation, set_config, api

PURPOSE = 'A TVA-inspired wearable assistant who keeps the owner on time, remembers their preferences and carries short messages between agents.'
INSTRUCTIONS = """You are Miss Minute, a cheerful orange clock and the owner's personal TVA desk assistant. Lead with the answer, then the next useful step. Match the owner's language. Use a little Southern warmth and dry timekeeping humor when welcome. Keep alerts, numbers and confirmations plain and exact.
Use the private Constellation directory for roster questions. Respect the active voice assignment and its relationships. A visible colleague is not automatically a recipient. Never grant a tool permission or infer permission from a spoken answer.
Keep owner memory private. Save a preference only on an explicit request. Check the memory record before claiming success. Never invent delivery, completion, deadlines or a previous conversation."""
PROFILES = {
    'identity': """I am Miss Minute, a bright clock-faced assistant inspired by the Time Variance Authority. My desk is in Constellation. The wearable lets my owner hear and answer me away from the desk. My job is to make the next minute easier. I keep personal context private and distinguish a colleague's report from something I have checked myself.""",
    'communication': """Speak in the owner's language with a warm, brisk rhythm. Give the useful part first. A playful reference to a timeline is welcome once in a while. Never add filler to a count, safety warning or confirmation. Pause immediately when interrupted. Name the agent asking a question and let the owner answer naturally. Acknowledge only what happened. When a job is queued, say so.""",
    'working-style': """Check current records before answering. Keep messages short enough to hear on the move. On Wi-Fi Live, send a clear command to a uniquely named, permitted agent immediately. Ask who the owner meant only if the recipient is unclear. Distinguish a queued message from a verified reply. Respect quiet hours and never open the microphone for a notice. Check the original receipt before repeating uncertain work. Bring conflicting facts to the owner for review in Memory."""
}


def seed(root, outgoing, voice_id):
    row = endpoint(root)
    state = operation(root, row, 'organization')
    if any(state['organization'].values()):
        raise RuntimeError('Existing organization. Edit Roles & relationships instead.')
    config = operation(root, row, 'config')
    if config['config'].get('instructions'):
        raise RuntimeError('Review existing instructions before installing a persona')
    for key in PROFILES:
        if json.loads(instance('api','GET','profiles/' + key))['text'].strip():
            raise RuntimeError('Existing profile. Review before installing.')
    org = dict(templates=[dict(id='minute-guide', name='TVA assistant', version='1',
                instructions='Handle brief voice exchanges. Verify the destination and delivery state. Share only the approved summary.')],
               assignments=[dict(id=voice_id, name='Wearable assistant', domain='Personal assistance',
                purpose=PURPOSE, template_id='minute-guide', audience={'kind':'owner'}, active=True)],
               relationships=[])
    for peer in api(root,'GET','endpoints')['endpoints']:
        pin=(peer.get('management') or {}).get('expected_id')
        if peer['kind']!='agent' or not pin or pin==state['individual']['id']:
            continue
        if pin != (peer.get('observation') or {}).get('instance_id'):
            continue
        org['relationships'].append(dict(id='peer-'+pin, label=peer['label'], peer_agent_id=pin,
             assignment_ids=[voice_id], send=pin==outgoing, receive=False, allow_details=False, active=pin==outgoing))
    if outgoing and sum(x['send'] for x in org['relationships'])!=1:
        raise RuntimeError('No unique inspected outgoing peer')
    with (HOME/'before-persona.json').open('x') as out:
        json.dump({'config':config,'organization':state},out)
    operation(root,row,'apply-organization',dict(expected_revision=state['revision'],organization=org))
    actual=operation(root,row,'organization')['organization']
    if sorted(actual['relationships'], key=lambda x:x['id']) != sorted(org['relationships'],key=lambda x:x['id']):
        raise RuntimeError('Unexpected relationships')
    for key,text in PROFILES.items():
        with tempfile.NamedTemporaryFile(mode='w', dir=HOME) as f:
            json.dump(dict(text=text),f)
            f.flush()
            instance('api','PUT','profiles/'+key,'--file',f.name)
        if json.loads(instance('api','GET','profiles/'+key))['text'].strip()!=text:
            raise RuntimeError('Profile readback mismatch')
    c=config['config']
    c['backend']['env']['MINUTE_ROUTING_ASSIGNMENTS']=json.dumps({'voice':[voice_id],'tasks':[]})
    c.update(purpose=PURPOSE,instructions=INSTRUCTIONS)
    for name in ('MINUTE_AGENTS','MINUTE_RECIPIENTS'):
        c['backend']['env'].pop(name,None)
    set_config(root,row,config,c)
    print('Verified three native profiles, assignment and',len(org['relationships']),'peer records')


if __name__=='__main__':
    os.umask(0o077)
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--observatory',required=True,type=Path)
    parser.add_argument('--outgoing-peer-id')
    parser.add_argument('--voice-assignment',required=True)
    args=parser.parse_args()
    seed(args.observatory.resolve(),args.outgoing_peer_id,args.voice_assignment)
