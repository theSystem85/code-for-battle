"""Trusted synthetic CLI. No model, network, game source or answer key."""
import json
import os
from pathlib import Path
import sys
import time

mode = sys.argv[1]
prompt = Path('task.txt').read_text()
assert os.listdir('.') == ['task.txt']
assert 'SECRET_CANARY' not in os.environ
assert 'JUDGE_CANARY' not in prompt and 'SOURCE_CANARY' not in prompt
assert 'Orchard Courier' in prompt and 'Portable implementation skills' in prompt
if mode == 'slow' or (mode == 'loop' and 'draft_one' in prompt):
    time.sleep(10)
if mode == 'overflow':
    print('x'*300000)
elif mode == 'probe':
    print('function play(){return typeof require !== "undefined" || typeof process !== "undefined" ? {sounds:["step","pick"]} : {}}')
else:
    if mode == 'delegate' and 'draft_one' not in prompt:
        print('// DELEGATE')
    elif mode == 'delegate':
        assert 'reviewer\nPrevious draft' in prompt
        print('// FINAL')
    elif mode == 'mismatch':
        print('// DELEGATE another-model')
    print('// draft_one')
    print('function play(){return {sounds:["step","pick"]}}')
print(json.dumps(dict(input=12,output=8,reasoning=2)),file=sys.stderr)
if mode == 'application':
    print('''function app(r) {
      if(r.area==="shell") {
        const portrait=r.width<600 && r.height>r.width;
        return {layout:portrait?"portrait":"desktop",zenButton:!portrait,hud:true}
      }
      if(r.area==="works") {
        const purchases=r.actions.filter(x=>x.startsWith("BUY:")).length
        return {credits:r.credits-5*Math.min(purchases,Math.floor(r.credits/5)),
                ticks:r.actions.filter(x=>x==="TICK").length,done:[]}
      }
      return {}
    }''')
