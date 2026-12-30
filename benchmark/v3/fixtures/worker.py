"""Fixed protocol double. No game implementation, model, tools or real media."""
import base64
import hashlib
import json
import os
import sys
import time

mode = sys.argv[1]
r = json.load(sys.stdin)
assert r['remaining_ms']>0 and r['deadline_ms']>0 and 'TOKEN' not in os.environ
assert r['protocol']==3 and 'judge' not in r and 'solution' not in r
if mode=='slow' or (mode=='slowagent' and r['role']=='delegate') or (mode=='slowbroker' and r['role']=='assets'):
    time.sleep(8)
if r['role']=='assets':
    assert 'project' not in r and 'inputs' not in r
    assert len({j['kind'] for j in r['batch']})==1
    items=[]
    for job in r['batch']:
        marker=('NO MEDIA / '+job['id']).encode()
        items.append(dict(id=job['id'],base64=base64.b64encode(marker).decode(),
                          sha256='wrong' if mode=='badasset' else hashlib.sha256(marker).hexdigest(),
                          original=True,approved=True,provider='mock',model='none',generation='stub-'+job['id']))
    print(json.dumps(dict(items=items)))
    sys.exit()

assert set(r['inputs'])=={'task.md','worker.md','assets.schema.json'}
assert r['model']=='synthetic'
assets=json.loads(r['inputs']['assets.schema.json'])['examples'][0]
assets.extend([dict(assets[0],id='extra'+str(i),file='assets/extra'+str(i)+'.webp') for i in range(2)])
html = """<!doctype html><html lang="en"><title>Fixture</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="style.css"><main><h1>Small fixture</h1>
<div id="map">Placeholder</div><div id="hud" aria-live="polite">Status</div>
<button id="zen">Zen</button><button id="pause">Pause game</button>
<span id="network">online</span></main><script src="main.js"></script></html>"""
files={'index.html':html,'main.js':"""document.querySelector('#zen').onclick=()=>{
 const panel=document.querySelector('#hud');panel.hidden=!panel.hidden
}
window.addEventListener('offline',()=>document.querySelector('#network').textContent='offline')
window.addEventListener('online',()=>document.querySelector('#network').textContent='online')""",
       'style.css':'button{min-height:44px} #map{height:200px;background:teal}',
       'README.md':'Incomplete synthetic test page.'}
if r['role']=='delegate':
    name='same' if mode=='conflict' else r['task']
    answer=dict(files={name+'.txt':r['task']},feedback='ready '+r['task'])
elif r['feedback']:
    assert r['track']=='B'
    assert r['feedback'][0]['note']=='ready one'
    assert r['feedback'][1]['status']==('conflict' if mode=='conflict' else 'ok')
    assert len(r['asset_receipts'])==(0 if mode=='badasset' else 6)
    answer=dict(files={'note.txt':'reviewed'},final=True)
else:
    if mode=='escape':
        files['../outside.js']='bad'
    answer=dict(files=files,assets=assets,final=r['track']=='A',
                delegates=['one','two'] if r['track']=='B' or mode=='delegateA' else [])
print(json.dumps(dict(model='other' if mode=='wrong' and r['role']=='delegate' else 'synthetic',
                      calls=1,answer=answer,usage=dict(input=100,output=999999 if mode=='overspend' else 40,
                                                      reasoning=5,total=140))))
