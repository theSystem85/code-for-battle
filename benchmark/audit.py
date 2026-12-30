"""Reproduce the coarse historical inventory for the pinned sample."""
from collections import Counter
import csv
from hashlib import sha256
import io
import json
from pathlib import Path
import re
import subprocess
import sys

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
BASE = (HERE/'baseline.txt').read_text().strip()
# Path and title triage only. A matching word is never implementation evidence.
AREAS = {
    'platform': 'multiplayer|network|peer|webrtc|lobby|session|sync|server|signall?ing|redis|latency|disconnect.*client',
    'archive': 'save|replay|checkpoint|compression|storage|indexeddb|cfbz|import.export',
    'lifecycle': 'offline|native|pwa|service.worker|startup|tutorial|onboarding|reload|demo|update|capacitor|ios|android',
    'terrain': 'terrain|map|water|shore|tile|biome|render|sprite|texture|webp|atlas|elevation|river|trees|animation|decorat|shore|pixel|atlas|forest|visual|shadow|lighting|canvas|webgl|webgpu|decoration|cliff|forest|river',
    'traffic': 'occupancy|collision|traffic|navigation|movement|pathfind|reservation|parking',
    'logistics': 'resource|dispatch|harvest|delivery|logistic|service|scheduling|queue|supply',
    'works': 'building|construction|production|power|econom|credit|workshop|money|energy|refinery',
    'settings': 'setting|config|preference|option|accordion|panel|binding',
    'shell': 'sidebar|button|layout|touch|audio|voice|sound|music|mobile|portrait|input|keyboard|gamepad|mouse|menu|tooltip|controls|dialog|haptic|pointer|overlay|label|shortcut|accessibility|hud|zoom|scroll|palette|cursor|profile|text|notification|manual|voice|accessib|zen.mode|modal|dialog|user.interface|landing|i18n|\\bui\\b',
    'quality': 'test|benchmark|tooling|vitest|e2e|spec|lint|ci\\b|workflow|release|performance|fps|debug|diagnostic|code.quality|repository',
}
# Conservative routing to a generic excluded bucket, including mixed subjects.
EXCLUDE = re.compile('combat|weapon|attack|missile|drone|turret|munition|projectile|artillery|'
                     'targeting|guidance|aircraft|apache|fighter|quadcopter|bomber|tank|'
                     'submarine|naval|rocket|warhead|explosion|minefield|defen[cs]e|enemy|'
                     'bullet|damage|howitzer|patriot|destroyer|gunship|airstrike|f[- ]?(22|35)|'
                     'firing|fire.control|ballistic|torpedo|mine.layer|mine.sweep|air.to.|air.unit',re.I)
ID = re.compile(r'[A-Z]+-[0-9a-f]{32}')


def area(text):
    if EXCLUDE.search(text):
        return 'excluded'
    return next((a for a,r in AREAS.items() if re.search(r,text,re.I)), 'review')


def git(*args):
    return subprocess.check_output(['git',*args],cwd=REPO)


def records():
    for shard in range(6):
        data = git('show',f'{BASE}:TODO/records/{shard}.jsonl')
        for line in data.splitlines():
            item = json.loads(line)
            if item['status']=='IMPLEMENTED':
                yield shard,item


def report(rows, name):
    buf = io.StringIO()
    csv.writer(buf,lineterminator='\n').writerows(rows)
    dest = HERE/'tmp'/name
    dest.parent.mkdir(exist_ok=True)
    if '--write' in sys.argv:
        dest.write_bytes(buf.getvalue().encode())
    elif dest.read_bytes()!=buf.getvalue().encode():
        raise SystemExit('inventory drift: '+name)
    print(name,sha256(buf.getvalue().encode()).hexdigest(),len(rows)-1,dict(Counter(r[-1] for r in rows[1:])))


def inventory():
    tree = git('ls-tree','-r','--name-only',BASE,'specs','src','styles','scripts','tests','index.html')
    paths = sorted(tree.decode().splitlines())
    specs = [p for p in paths if p.startswith('specs/')]
    codes = {p:'S%03d'%n for n,p in enumerate(specs,1)}
    # Opaque keys for mixed or unreviewed names. Resolve locally by sorted path.
    candidates = {p for p in paths if area(p.split('/',1)[-1]) not in ('review','excluded')}
    safe = {p for p in candidates if p.endswith(('.md','.js','.mjs','.css','.html'))}
    by_id = {}
    # Search for stable IDs only, never copy passages, filenames or test titles.
    for start in range(0,len(safe),100):
        batch = sorted(safe)[start:start+100]
        proc = subprocess.run(['git','grep','-o','-E',ID.pattern,BASE,'--',*batch],
                              cwd=REPO,capture_output=True,check=False)
        if proc.returncode not in (0,1):
            raise SystemExit('baseline ID lookup failed')
        for hit in proc.stdout.decode().splitlines():
            path,key = hit[len(BASE)+1:].rsplit(':',1)
            by_id.setdefault(key,set()).add(path)
    items = sorted(records(),key=lambda pair:pair[1]['index'])
    assert len({x['id'] for _,x in items})==len(items)
    counts = Counter()
    table = [['index','id','shard','area','spec_keys','source_keys','test_keys','status']]
    def ref(p):
        return codes.get(p) or sha256(p.encode()).hexdigest()[:16]
    reviewed = {
        1081: ('archive','051-save-game-import-export','saveGame','saveGame'),
        1444: ('archive','compressed-save-files','storage/saveRecordCodec','saveRecordCodec'),
        1445: ('archive','save-editor-cfbz','ui/saveEditorFormat','saveEditorFormat'),
        1468: ('archive','066-savegame-storage-dnd','saveGame','saveGame'),
        1447: ('shell','zen-mode','ui/zenMode','zenMode'),
        1432: ('shell','000-global-specs','ui/settingsModal','e2e/voiceInputLayout'),
        1466: ('shell','043-sidebar-action-button-style','ui/pauseButtonIcon','pauseButtonIcon'),
        1415: ('quality','dev-release-descriptions','ui/releaseDigest','devReleaseDescriptions'),
        1440: ('settings','local-ai-ordinary-economy-and-commentary','ui/settingsModal','e2e/localAiModelSettings'),
        1438: ('works','2026-12-29-production-power-deficit','production/timing','productionPowerRate'),
        1407: ('works','2026-12-25-building-power-disconnect','game/buildingPowerDisconnect','buildingPowerDisconnect'),
        632: ('lifecycle','095-offline-mode','pwa/offlineState','offlineMode'),
    }
    for shard,item in items:
        key = item['id']
        domain = area(item['title'])
        if domain=='review':
            domain = area(item['subsystem'])
        refs = {s.split('#')[0].split(':')[0] for s in item['references']+item['implementationRefs']
                if isinstance(s,str)}
        links = (refs | by_id.get(key,set())) & safe
        if item['index'] in reviewed:
            domain,spec,src,test = reviewed[item['index']]
            test = test if '/' in test else 'unit/'+test
            manual = {'specs/'+spec+'.md','src/'+src+'.js','tests/'+test+'.test.js'}
            assert manual.issubset(paths)
            links |= manual
        if domain=='excluded':
            links = set()
        docs = links & codes.keys()
        tests = {p for p in links if p.startswith('tests/')}
        code = links - docs - tests
        counts.update(docs)
        status = ('excluded' if domain=='excluded' else 'needs-scope-review' if domain=='review'
                  else 'unmapped' if not docs else 'needs-code-evidence' if not code
                  else 'partial' if not tests else 'linked-unverified')
        table.append([item['index'],key,shard,domain,
                      *[' '.join(sorted(map(ref,group))) for group in (docs,code,tests)],status])
    spec_table = [['key','path_sha256_prefix','kind','linked_items','area']]
    for p in specs:
        spec_table.append([codes[p],sha256(p.encode()).hexdigest()[:16],Path(p).suffix,
                           counts[p],area(p[6:]) if p.endswith('.md') else 'support'])
    report(spec_table,'spec-inventory-2026-12-30.csv')
    report(table,'implemented-inventory-2026-12-30.csv')
    print('areas',dict(Counter(r[3] for r in table[1:])))
    print('distinct linked specs',len(counts))
    if '--item' in sys.argv:
        row = next(r for r in table[1:] if str(r[0])==sys.argv[sys.argv.index('--item')+1])
        print(*row)
        for path in paths:
            if ref(path) in ' '.join(row[4:7]).split():
                print(ref(path),path)
    if '--resolve' in sys.argv:
        for path in paths:
            if ref(path) in sys.argv[2:]:
                print(ref(path),path)


if __name__ == '__main__':
    inventory()
