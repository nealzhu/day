"""Build deterministic, whole-coverage WenKai revisions for the M6.2 experiments."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from hashlib import sha256
from importlib.resources import files
from io import BytesIO
import json
from pathlib import Path
import re

from fontTools import subset
from fontTools.ttLib import TTFont

UPSTREAM = '2d73eea94ad808999d90c0000c239a84a33b09d4bc6ab6c5b8bbf1eda8a7fc8b'
ROOT = Path(__file__).resolve().parents[2]
CORPUS = ROOT / 'tests/fixtures/font-corpus'
LICENSE = ROOT / 'labs/typography/fonts/v1.530-r1/OFL.txt'
M4_TRAINING = ('lab-code', 'lab-depth')


def chunks(items, size):
    return [items[i:i + size] for i in range(0, len(items), size)]


def document_masks():
    documents = (CORPUS / 'training.txt').read_text(encoding='utf-8').strip().split('\n\n')
    for slug in M4_TRAINING:
        documents.append((ROOT / f'tests/fixtures/typography/{slug}/index.md').read_text(encoding='utf-8'))
    masks = defaultdict(int)
    for index, text in enumerate(documents):
        for cp in map(ord, set(text)):
            masks[cp] |= 1 << index
    return masks


def frequency_rank(ideographs, masks):
    counts = Counter()
    with files('jieba').joinpath('dict.txt').open(encoding='utf-8') as dictionary:
        for line in dictionary:
            word, count, *_ = line.split()
            for cp in map(ord, word):
                if cp in ideographs:
                    counts[cp] += int(count)
    # Local document frequency modestly promotes characters used in prose and code documentation.
    return sorted(ideographs & (counts.keys() | masks.keys()),
                  key=lambda cp: (-(counts[cp] + 350 * masks[cp].bit_count()), cp))


def cooccurrence_groups(band, masks, size):
    ranked = {cp: i for i, cp in enumerate(band)}
    remaining = dict.fromkeys(band)
    groups = []
    while remaining:
        seed = next(iter(remaining))
        del remaining[seed]
        scores = Counter()
        for cp in remaining:
            common = (masks[seed] & masks[cp]).bit_count()
            union = (masks[seed] | masks[cp]).bit_count()
            scores[cp] = common / union if union else 0
        group = [seed, *sorted(remaining, key=lambda cp: (-scores[cp], ranked[cp]))[:size - 1]]
        for cp in group[1:]:
            del remaining[cp]
        groups.append(group)
    return groups


def groups_for(available, strategy):
    masks = document_masks()
    han_blocks = ((0x3400, 0x4DBF), (0x4E00, 0x9FFF), (0xF900, 0xFAFF), (0x20000, 0x3347F))
    ideographs = {cp for cp in available if any(start <= cp <= end for start, end in han_blocks)}
    interface = set(map(ord, (CORPUS / 'interface.txt').read_text(encoding='utf-8'))) & ideographs
    ranking = [cp for cp in frequency_rank(ideographs, masks) if cp not in interface]
    core = sorted(interface | set(ranking[:260]))
    # Keep ordinary Latin, combining marks and punctuation together for shaping.
    symbol_blocks = ((0, 0x036F), (0x2000, 0x206F), (0x3000, 0x303F), (0xFF00, 0xFFEF))
    symbols = {cp for cp in available if any(start <= cp <= end for start, end in symbol_blocks)}
    groups = [('interface', core), ('symbols', sorted(symbols))]
    offset = 260
    for end, size in ((1000, 32), (2500, 20), (4700, 16), (9000, 30)):
        band = ranking[offset:end]
        packs = cooccurrence_groups(band, masks, size) if strategy == 'cooccurrence' and offset < 4700 else chunks(band, size)
        groups.extend(('ranked', pack) for pack in packs)
        offset = end
    groups.extend(('rare', pack) for pack in chunks(sorted(available - symbols - set(core) - set(ranking[260:9000])), 192))
    points = [point for _, pack in groups for point in pack]
    if set(points) != available or len(points) != len(available):
        raise ValueError('Font partition has gaps or duplicate code points')
    return groups


def css_ranges(points):
    intervals = []
    for cp in points:
        if intervals and cp == intervals[-1][1] + 1:
            intervals[-1][1] = cp
        else:
            intervals.append([cp, cp])
    return ','.join(f'U+{first:X}' if first == last else f'U+{first:X}-{last:X}' for first, last in intervals)


def build_subset(job):
    original, destination, tier, points = job
    points = sorted(points)
    options = subset.Options()
    options.layout_features = ['*']
    options.name_IDs = ['*']
    options.name_languages = ['*']
    options.name_legacy = True
    options.recalc_bounds = False
    options.recalc_average_width = False
    buffer = BytesIO()
    with TTFont(original, recalcTimestamp=False) as font:
        worker = subset.Subsetter(options=options)
        worker.populate(unicodes=points)
        worker.subset(font)
        font.flavor = 'woff2'
        font.save(buffer)
    with TTFont(buffer) as check:
        if set(check.getBestCmap()) != set(points):
            raise ValueError(f'Cmap differs from declarations in {tier} subset starting at U+{points[0]:04X}')
    data = buffer.getvalue()
    filename = sha256(data).hexdigest()[:20] + '.woff2'
    (destination / filename).write_bytes(data)
    return {'file': filename, 'tier': tier, 'bytes': len(data), 'points': len(points), 'ranges': css_ranges(points)}


def generate(original, output, strategy, jobs):
    output.mkdir()
    with TTFont(original) as font:
        available = set(font.getBestCmap())
    groups = groups_for(available, strategy)
    with ProcessPoolExecutor(jobs) as pool:
        assets = list(pool.map(build_subset, ((original, output, tier, points) for tier, points in groups)))
    # Keep the same font alias and loading policy as the existing delivery.
    css = ''.join(
        '@font-face{font-family:"Day Reading";src:url("./' + asset['file'] + '")format("woff2");'
        'font-style:normal;font-display:swap;font-weight:400;unicode-range:' + asset['ranges'] + ';}\n'
        for asset in assets
    )
    (output / 'faces.css').write_text(css, encoding='utf-8')
    (output / 'OFL.txt').write_bytes(LICENSE.read_bytes())
    return {'strategy': strategy, 'upstream': UPSTREAM, 'codepoints': len(available),
            'assets': [{k: v for k, v in asset.items() if k != 'ranges'} for asset in assets],
            'cssSha256': sha256(css.encode()).hexdigest()}


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('original', type=Path)
    cli.add_argument('output', type=Path)
    cli.add_argument('--strategy', required=True, choices=('frequency', 'cooccurrence'))
    cli.add_argument('--jobs', type=int, default=4)
    options = cli.parse_args()
    if sha256(options.original.read_bytes()).hexdigest() != UPSTREAM:
        raise ValueError('Expected the pinned LXGW WenKai Regular v1.530 TTF')
    print(json.dumps(generate(options.original, options.output, options.strategy, options.jobs), indent=2))
