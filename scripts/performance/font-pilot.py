"""Make corpus subsets from approved WOFF2 files for a local comparison."""
import argparse
import hashlib
import json
import re
from io import BytesIO
from pathlib import Path

from fontTools import subset
from fontTools.merge import Merger
from fontTools.ttLib import TTFont


def decode_range(value):
    for item in value.removeprefix('U+').split(',U+'):
        start, _, end = item.partition('-')
        yield from range(int(start.replace('?', '0'), 16), int((end or start).replace('?', 'F'), 16) + 1)


def encode_range(points):
    intervals = []
    for point in sorted(points):
        if intervals and intervals[-1][1] == point - 1:
            intervals[-1][1] = point
        else:
            intervals.append([point, point])
    return ','.join(f'U+{first:X}' if first == last else f'U+{first:X}-{last:X}' for first, last in intervals)


def write_subset(build, data):
    key = f'{hashlib.sha256(data).hexdigest()[:20]}.woff2'
    (build / key).write_bytes(data)
    return key


def make_candidate(source, build, corpus):
    build.mkdir()
    rules = []
    added_bytes = 0
    files = 0
    options = subset.Options()
    options.layout_features = ['*']
    options.name_IDs = ['*']
    options.name_legacy = True
    for rule in (source / 'faces.css').read_text(encoding='utf-8').splitlines():
        name = re.search(r'"\./([0-9a-f]+\.woff2)"', rule)[1]
        ranges = re.search(r'unicode-range:([^;}]+)', rule)[1]
        declared = set(decode_range(ranges))
        selected = declared & corpus
        rules.append(rule)
        if not selected or selected == declared:
            continue

        original = source / name
        buffer = BytesIO()
        with TTFont(original, recalcTimestamp=False) as font:
            worker = subset.Subsetter(options=options)
            worker.populate(unicodes=selected)
            worker.subset(font)
            font.save(buffer)
        data = buffer.getvalue()
        if len(data) >= original.stat().st_size * 0.7:
            continue
        with TTFont(BytesIO(data)) as font:
            if set(font.getBestCmap()) != selected:
                raise ValueError(f'{name}: subset cmap differs from its declared ranges')

        key = write_subset(build, data)
        rules[-1] = rule.replace(ranges, encode_range(declared - selected))
        rules.append(rule.replace(name, key).replace(ranges, encode_range(selected)))
        files += 1
        added_bytes += len(data)

    (build / 'faces.css').write_text('\n'.join(rules) + '\n', encoding='utf-8')
    (build / 'OFL.txt').write_bytes((source / 'OFL.txt').read_bytes())
    print(f'{build}: {len(corpus)} corpus codepoints, {files} extra WOFF2 files, {added_bytes} bytes')


def combine_candidate(source, build):
    build.mkdir()
    inputs = sorted(source.glob('*.woff2'))
    names = {file.name for file in inputs}
    codepoints = set()
    for file in inputs:
        with TTFont(file) as font:
            codepoints.update(font.getBestCmap())
    with TTFont(inputs[0]) as font:
        created, modified = font['head'].created, font['head'].modified
    buffer = BytesIO()
    with Merger().merge([str(file) for file in inputs]) as font:
        font.flavor = 'woff2'
        font.recalcTimestamp = False
        font['head'].created, font['head'].modified = created, modified
        font.save(buffer)
    with TTFont(buffer) as font:
        if set(font.getBestCmap()) != codepoints:
            raise ValueError('Merged subset cmap differs from the union of input cmaps')
    data = buffer.getvalue()
    key = write_subset(build, data)

    rules = []
    shared_rule = None
    for rule in (source / 'faces.css').read_text(encoding='utf-8').splitlines():
        name = re.search(r'"\./([0-9a-f]+\.woff2)"', rule)[1]
        if name in names:
            ranges = re.search(r'unicode-range:([^;}]+)', rule)[1]
            shared_rule = rule.replace(name, key).replace(ranges, encode_range(codepoints))
        else:
            rules.append(rule)
    if shared_rule is None:
        raise ValueError('No face declaration for the merged subset')
    (build / 'faces.css').write_text('\n'.join([*rules, shared_rule]) + '\n', encoding='utf-8')
    (build / 'OFL.txt').write_bytes((source / 'OFL.txt').read_bytes())
    print(f'{build}: {len(codepoints)} shared codepoints, 1 extra WOFF2 file, {len(data)} bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('capture', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--baseline', type=Path, required=True, help='Directory of the restored v1.530 font baseline')
    args = parser.parse_args()
    capture = json.loads(args.capture.read_text(encoding='utf-8'))
    source = args.baseline
    args.output.mkdir(exist_ok=True)
    make_candidate(source, args.output / 'home', set(capture['/']['codepoints']))
    training = ['/', '/posts/lab-tech/', '/posts/lab-life/']
    corpus = set().union(*(capture[path]['codepoints'] for path in training))
    make_candidate(source, args.output / 'reading', corpus)
    combine_candidate(args.output / 'reading', args.output / 'shared')
