"""Validate the public request contract and bounded, content-addressed receipts."""
import base64
import hashlib
import re

COST = {'image':2,'video':4,'sfx':1,'voice':1}
FORMATS = {'image':('webp',0,0),'video':('webm',1,6),'sfx':('wav',1,10),'voice':('wav',1,10)}
MAX_MEDIA = 8*1024*1024


def validate(requests, prior):
    if not isinstance(requests,list) or len(requests)+len(prior)>16:
        raise ValueError
    ids = {x['id'] for x in prior}
    files = {x['file'] for x in prior}
    for r in requests:
        if not isinstance(r,dict) or set(r)!={'id','file','kind','prompt','seconds'}:
            raise ValueError
        ext,low,high = FORMATS[r['kind']]
        if (not re.fullmatch('[a-z][a-z0-9_-]{0,39}',r['id']) or r['id'] in ids
                or not re.fullmatch(r'assets/[a-z][a-z0-9_-]{0,39}\.'+ext,r['file'])
                or r['file'] in files or type(r['seconds']) is not int
                or not low<=r['seconds']<=high or not isinstance(r['prompt'],str)
                or not r['prompt'].strip() or not 8<=len(r['prompt'])<=600):
            raise ValueError
        ids.add(r['id'])
        files.add(r['file'])


def batches(jobs, units):
    # One modality resident at a time. Stable ordering within each group.
    for kind,cost in COST.items():
        group = [r for r in jobs if r['kind']==kind]
        size = units//cost
        for i in range(0,len(group),size):
            yield group[i:i+size]


def receipt(batch, response, mock):
    items = response['items']
    if not isinstance(items,list) or len(items)!=len(batch):
        raise ValueError
    outputs = []
    for job,item in zip(batch,items):
        data = base64.b64decode(item['base64'],validate=True)
        digest = hashlib.sha256(data).hexdigest()
        if (item['id']!=job['id'] or item['sha256']!=digest or not 0<len(data)<=MAX_MEDIA
                or item['original'] is not True or item['approved'] is not True
                or not all(re.fullmatch('[a-zA-Z0-9._:/-]{1,120}',item[k]) for k in ('provider','model','generation'))):
            raise ValueError
        meta = {k:item[k] for k in ('id','provider','model','generation','sha256','original','approved')}
        meta.update(file=job['file'],kind=job['kind'],bytes=len(data),mock=mock,
                    prompt_sha256=hashlib.sha256(job['prompt'].encode()).hexdigest())
        outputs.append((meta,data))
    return outputs
