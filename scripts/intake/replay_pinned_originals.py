#!/usr/bin/env python3
"""Fetch only the already-pinned official originals. No paid provider fallback.
Retain a receipt for each attempt; unavailable or changed bytes are never fixtures.
"""
import concurrent.futures, hashlib, json, sys, urllib.request
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
PINS=ROOT/'server/fixtures/official-source-transport/intake-i11-i12-production-readback-20261203.json'
LIMIT=25*1024*1024
def sha(b):return hashlib.sha256(b).hexdigest()
def attempt(item,directory):
    name,url,expected=item
    row=dict(name=name,url=url,expected_sha256=expected)
    try:
        req=urllib.request.Request(url,headers={'Accept':'application/pdf,text/html;q=0.9,*/*;q=0.1','User-Agent':'Lighthouse-source-identity-replay/1.0'})
        with urllib.request.urlopen(req,timeout=20) as response:
            row.update(http_status=response.status,final_url=response.geturl())
            data=response.read(LIMIT+1)
        row.update(bytes=len(data),actual_sha256=sha(data))
        if not data or len(data)>LIMIT: raise ValueError('source size outside bound')
        if sha(data)!=expected: raise ValueError('original SHA-256 mismatch')
        if name.endswith('.pdf') and not data.startswith(b'%PDF-'): raise ValueError('not PDF')
        (directory/name).write_bytes(data)
        row['status']='EXACT_BYTES'
    except Exception as exc:
        row.update(status='UNEXERCISED',reason=f'{type(exc).__name__}: {exc}')
    return row

def main(directory):
    out=Path(directory);out.mkdir(parents=True,exist_ok=True)
    pins=json.loads(PINS.read_text())['requirements']
    items=[]
    for r in pins['I11']['examples']:
        items.append((r['source_content_id']+'.pdf',r['url'],r['original_sha256']))
    for r in pins['I12']['examples']:
        items.extend([(r['source_content_id']+'.pdf',r['pdf_url'],r['pdf_sha256']),
                      (r['source_content_id']+'.htm',r['html_url'],r['html_sha256'])])
    assert len(items)==6 and len({i[0] for i in items})==6
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as executor:
        rows=list(executor.map(lambda item:attempt(item,out),items))
    for row in rows: print('PINNED_SOURCE_ACQUISITION',json.dumps(row),flush=True)
    (out/'acquisition.json').write_text(json.dumps(dict(contract='intake-pinned-original-acquisition-v1',
        sources=rows,canonical_admission=False,production_mutations=0),indent=2)+'\n')
    if any(r['status']!='EXACT_BYTES' for r in rows):sys.exit(1)
if __name__=='__main__':main(sys.argv[1])
