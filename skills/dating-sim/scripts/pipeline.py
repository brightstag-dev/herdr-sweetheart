import argparse, json, zipfile, os
from tempfile import TemporaryDirectory
from pathlib import Path
from PIL import Image, ImageOps, ImageDraw, ImageChops
SIZE=(1920,1080)
CARDS=['card'+s+'.png' for s in ('','_happy','_smirking','_embarrassed','_surprised','_seductive','_worried','_sad','_thinking','_proud')]
ART=['source.png','background.png']+CARDS
ICONS=[s.replace('card','icon',1) for s in CARDS]
ALL=ART+ICONS
BASE = ['card.png', 'background.png']
VARIANTS = CARDS[1:] + ICONS[1:]
STAGE = '.regenerate'


def valid(p):
    try:
        with Image.open(p) as im:
            im.load()
            if im.format!='PNG' or im.size!=((512,512) if p.name in ICONS else SIZE): return False
            if p.name in CARDS+ICONS:
                if im.mode!='RGBA': return False
                h=im.getchannel('A').histogram(); total=sum(h)
                return h[0]>total*.01 and h[255]>total*.01
            return 'A' not in im.getbands() or im.getchannel('A').getextrema()==(255,255)
    except (OSError,ValueError,SyntaxError,Image.DecompressionBombError): return False

def save_asset(job, name, image):
    with TemporaryDirectory(dir=job, prefix='.asset-') as folder:
        tmp = Path(folder)/name
        image.save(tmp)
        if not valid(tmp):
            raise ValueError('Invalid output for '+name)
        if valid(job/name):
            raise ValueError('Valid asset exists: '+name)
        tmp.replace(job/name)

def ingest(job,name,src):
    if name not in ART: raise ValueError('Unknown art asset')
    dst=job/name
    if valid(dst): raise ValueError('Valid asset exists; explicitly remove it before replacing')
    with Image.open(src) as raw:
        im=ImageOps.exif_transpose(raw)
        if name in CARDS:
            im=im.convert('RGBA'); h=im.getchannel('A').histogram()
            if h[0]<sum(h)*.01 or h[255]<sum(h)*.01: raise ValueError('Missing meaningful native alpha; reject before padding')
            im=ImageOps.contain(im,SIZE,Image.Resampling.LANCZOS)
            canvas=Image.new('RGBA',SIZE); canvas.paste(im,((1920-im.width)//2,(1080-im.height)//2)); im=canvas
        else: im=ImageOps.fit(im.convert('RGB'),SIZE,Image.Resampling.LANCZOS)
        save_asset(job,name,im)

def icons(job, variants_only=False):
    boxes=json.loads((job/'boxes.json').read_text()) if (job/'boxes.json').exists() else {}
    for card,icon in zip(CARDS,ICONS):
        if variants_only and card == CARDS[0]: continue
        if valid(job/icon): continue
        if not valid(job/card): raise ValueError('Invalid '+card)
        with Image.open(job/card) as im:
            x0,y0,x1,y1=im.getchannel('A').getbbox(); w=x1-x0; h=y1-y0
            side=min(w,max(1,int(h*.48))); cx=(x0+x1)//2
            box=boxes.get(card,[cx-side//2,y0,cx-side//2+side,y0+side])
            if len(box)!=4 or box[2]<=box[0] or box[3]<=box[1]: raise ValueError('Bad crop '+card)
            crop=ImageOps.fit(im.crop(tuple(box)),(512,512),Image.Resampling.LANCZOS)
            mask=Image.new('L',(2048,2048)); ImageDraw.Draw(mask).ellipse((0,0,2047,2047),fill=255)
            crop.putalpha(ImageChops.multiply(crop.getchannel('A'),mask.resize((512,512),Image.Resampling.LANCZOS)))
            save_asset(job,icon,crop)


def characters(root, paired=False):
    markers = set(ALL) | {'job.json'}
    def fail(error):
        raise error
    for folder, dirs, files in os.walk(root, onerror=fail):
        dirs[:] = sorted(d for d in dirs if not d.startswith('.') and d != 'node_modules')
        names = {name.lower() for name in files}
        if (names.issuperset(BASE) if paired else names & markers):
            yield Path(folder)

def status(job, mode):
    groups = {'present': [], 'missing': [], 'invalid': []}
    for name in (ALL if mode == 'create' else ALL[1:]):
        path = job/name
        key = 'missing' if not path.exists() else 'present' if valid(path) else 'invalid'
        groups[key].append(name)
    print(job)
    for key, names in groups.items():
        print('  {}: {}'.format(key, ', '.join(names) or '-'))

    if mode != 'create':
        if set(BASE) & set(groups['invalid']):
            print('  blocked: invalid base artwork')
        elif mode == 'regenerate':
            print('  regenerate:', ', '.join(VARIANTS))

def init_job(job):
    job.mkdir(parents=True, exist_ok=True)
    state = job/'job.json'
    if not state.exists():
        data = {'character': job.name, 'variant_reference': 'card.png', 'reviews': {}}
        with state.open('x', encoding='utf-8') as f:
            json.dump(data, f, indent=2)

def next_step(job, mode):
    cards = CARDS[1:] if mode != 'create' else ART
    icons_needed = ICONS[1:] if mode == 'regenerate' else ICONS
    for name in cards:
        if not valid(job/name):
            return name
    return 'icons' if any(not valid(job/name) for name in icons_needed) else 'done'

def commit(job):
    stage = job/STAGE
    if next_step(stage, 'regenerate') != 'done':
        raise SystemExit('Incomplete regeneration. Finish and review all variants first.')
    for name in VARIANTS:
        (stage/name).replace(job/name)
    if not any(stage.iterdir()):
        stage.rmdir()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('job', type=Path)
    parser.add_argument('action', choices=['status','next','ingest','icons','package','commit'])
    parser.add_argument('--mode', choices=['create','fix','regenerate'], default='create')
    parser.add_argument('asset', nargs='?')
    parser.add_argument('file', nargs='?', type=Path)
    args = parser.parse_args()
    job = args.job.resolve()
    if args.action == 'status':
        if not job.is_dir():
            parser.error('No such directory: '+str(job))
        folders = list(characters(job, paired=args.mode != 'create'))
        if not folders:
            print('No matching character folders')
        for folder in folders:
            status(folder, args.mode)
        return

    if args.action == 'commit' and args.mode != 'regenerate':
        parser.error('commit requires --mode regenerate')
    if args.action == 'package' and args.mode != 'create':
        parser.error('Run package separately after finishing the job')
    if args.mode != 'create':
        if not all(valid(job/name) for name in BASE):
            parser.error('Select a character with valid card.png and background.png')
    elif job.is_dir() and not any((job/n).is_file() for n in ALL+['job.json']):
        if next(characters(job), None):
            parser.error('Select one character from status')

    staged = args.mode == 'regenerate'
    target = job/STAGE if staged else job
    if staged and target.is_symlink():
        parser.error('Regeneration directory cannot be a symlink')
    if args.action == 'commit':
        commit(job)
    elif args.action == 'next':
        init_job(job)
        print(next_step(target, args.mode))
    elif args.action == 'ingest':
        allowed = ART if args.mode == 'create' else CARDS[1:]
        if not args.file or args.asset not in allowed:
            parser.error('ingest requires an allowed ASSET and GENERATED_FILE')
        init_job(job)
        target.mkdir(exist_ok=True)
        ingest(target,args.asset,args.file)
    elif args.action == 'icons':
        icons(target, variants_only=staged)
    else:
        missing = [n for n in ALL if not valid(job/n)]
        if missing:
            raise SystemExit('Invalid/missing: '+', '.join(missing))
        archive = job.parent/(job.name+'.zip')
        with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED) as f:
            for name in ALL:
                f.write(job/name,job.name+'/'+name)
        print(archive)

if __name__=='__main__': main()
