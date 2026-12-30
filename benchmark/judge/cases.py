"""Private v2 black-box observations. Literal results, no reference solution."""
CASES = []


def case(area, request, *groups):
    CASES.append((dict(area=area, **request), [(area, 2, g) for g in groups]))


case('shell', dict(width=390,height=844,actions=['Z','SETTINGS','AUDIO','PAUSE']),
     dict(layout='portrait',zenButton=False),dict(hud=False,panel='audio',focus='search'),
     dict(paused=True,pauseLabel='Resume game'))
case('shell', dict(width=900,height=700,actions=['Z','SETTINGS','ESC','Z']),
     dict(layout='desktop',zenButton=True,hud=True),dict(panel='map',focus='settingsButton',pauseLabel='Pause game'))

case('settings',dict(seed=7,actions=['EDIT:8','REFUSE','TOGGLE:b','TOGGLE:a']),
     dict(seed=7,draft=8,dirty=True),dict(regenerations=0,open=['a','b']))
case('settings',dict(seed=2,actions=['EDIT:4','APPLY','APPLY','EDIT:6','RESET','TOGGLE:x','REOPEN']),
     dict(seed=4,draft=4,dirty=False),dict(regenerations=1,open=[]))
case('settings',dict(seed=1,actions=['EDIT:1','TOGGLE:b','TOGGLE:a','TOGGLE:b']),
     dict(open=['a'],dirty=False,regenerations=0))

case('terrain',dict(seed=0,width=5,height=4,view=[1,1,3,2],courier=[2,2]),
     dict(rows=['.....','..~..','.#..~','...#.']),dict(visible=['.~.','#@.']),dict(mask=6))
case('terrain',dict(seed=4,width=5,height=4,view=[-1,2,4,4],courier=[0,0]),
     dict(rows=['.....','.~...','...~.','.~...'],mask=6),dict(visible=['...','.~.']))

case('traffic',dict(size=[5,3],pixel=[17,31],id='a',
                    cells=[[1,1,'a'],[2,1,'a'],[4,1,'#'],[3,2,'other']],moves='RRDLU'),
     dict(path=[[2,1],[1,1],[1,0]]),dict(ticks=5,blocked=2),dict(anchor=[1,0],footprint=[[1,0],[2,0]]))
case('traffic',dict(size=[4,2],pixel=[15,0],id='b',cells=[[2,0,'b']],moves='LRRRU'),
     dict(blocked=3,anchor=[2,0]),dict(path=[[1,0],[2,0]],ticks=5))

grid = [['g','me',5,True],['h','me',5,False],['d','me',-10,True],['x','other',80,True]]
case('works',dict(owner='me',buildings=grid,credits=11,actions=[
    'BUY:a','BUY:b','BUY:c','TICK','SWITCH:h','TICK','PAUSE','TICK','PAUSE','TICK']),
    dict(credits=1,ticks=3),dict(done=['a'],queue=[['b',20]]),dict(rate=10))
case('works',dict(owner='me',buildings=grid,credits=5,actions=[
    'BUY:q','TICK','SWITCH:g','SWITCH:x','TICK']),
    dict(rate=1,queue=[['q',14]]),dict(ticks=2,credits=0,done=[]))

jobs = [['late',4,2],['first',2,1],['last',1,1]]
case('logistics',dict(stock=7,jobs=jobs,ticks=5),
     dict(deliveries=[['first',2,3],['late',3,5]]),dict(cargo=['late',1,7]),
     dict(stock=1,remaining=[0,0,1]))
case('logistics',dict(stock=3,jobs=jobs,ticks=8),
     dict(cargo=None,stock=0,remaining=[3,0,1]),dict(deliveries=[['first',2,3],['late',1,5]]))

current = dict(name='Orig',coins=5,tiles='...')
legacy = dict(name='Old',coins=3,tiles='..##.')
case('archive',dict(current=current,files=['bad','{"name":"Old","coins":3,"tiles":"..##."}'],
                    drop=False,edits=dict(name='Bee',coins=12,tiles='#')),
     dict(active=legacy,imported=['Old'],errors=1),
     dict(draft=dict(name='Bee',coins=12,tiles='..##.'),packed='C2|Bee|12|2.2#1.',bytes=16,tileCount=5))
case('archive',dict(current=current,files=['C2|West|9|12#','C2|East|1|1.'],drop=True,edits=dict(coins=-1)),
     dict(active=dict(name='West',coins=9,tiles='#'*12),imported=[],packed='C2|West|9|12#',bytes=13))
case('archive',dict(current=current,files=['C2|A|0|65.','C2|Z|1|02#','C2|Y|1|2.x','C2|Ok|0|1.','C2|B|5|1#'],
                    drop=False,edits={}),dict(errors=3,active=current,imported=['Ok','B']))
case('archive',dict(current=current,files=['{}','C2|X|1000|2#'],drop=False,edits={}),
     dict(errors=2,active=current,packed='C2|Orig|5|3.',tileCount=3))

case('lifecycle',dict(native=False,forced=False,online=True,probeFailed=True,ready=False,
                      saved=dict(completed=False,stepIndex=0),actions=['NEXT','DEMO','UPDATE','PEER','RELOAD']),
     dict(offline=True,multiplayer=False,canStart=False,worker=True),
     dict(lesson='map',demo=True,pending=True,peer=True,checkpoints=0))
case('lifecycle',dict(native=True,forced=True,online=True,probeFailed=False,ready=False,
                      saved=dict(completed=False,stepId='welcome',stepIndex=2),actions=['DEMO','UPDATE','RELOAD','RELOAD','NEXT']),
     dict(offline=True,worker=False,canStart=True),dict(restored='welcome',lesson='map',checkpoints=1,pending=False,demo=False))
case('lifecycle',dict(native=False,forced=False,online=False,probeFailed=False,ready=True,
                      saved=dict(completed=True,stepIndex=1),actions=['NEXT']),
     dict(lesson=None,canStart=True,offline=True,multiplayer=False))
