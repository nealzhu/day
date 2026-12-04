"""Summarize the M6 browser and Lighthouse runs and calculate Unicode-range utilization."""
import argparse
from collections import defaultdict
import gzip
import json
from math import ceil
from pathlib import Path
import re
from statistics import median

import brotli


def spread(values):
    values = sorted(values)
    if not values:
        return None
    return {'n': len(values), 'median': round(median(values), 4), 'min': round(values[0], 4),
            'max': round(values[-1], 4)}


def ranges(values):
    points = set()
    for item in values.split(','):
        first, _, last = item.removeprefix('U+').partition('-')
        points.update(range(int(first.replace('?', '0'), 16), int((last or first).replace('?', 'F'), 16) + 1))
    return points


def font_stats(directory):
    source = (directory / 'faces.css').read_bytes()
    chars = {}
    sizes = []
    for rule in re.findall(r'@font-face\{([^}]+)\}', source.decode()):
        name = re.search(r'"\./([a-f0-9]+\.woff2)"', rule)[1]
        chars[name] = ranges(re.search(r'unicode-range:([^;}]+)', rule)[1])
        sizes.append((directory / name).stat().st_size)
    total_chars = set().union(*chars.values())
    return chars, {'count': len(sizes), 'woff2': sum(sizes), 'codepoints': len(total_chars),
                   'size': {**spread(sizes), 'p95': sorted(sizes)[ceil(len(sizes) * .95) - 1]},
                   'css': {'raw': len(source), 'gzip': len(gzip.compress(source, mtime=0)),
                           'brotli': len(brotli.compress(source))}}


def woff(request):
    return request['url'].split('?')[0].endswith('.woff2')


def network(requests):
    files = [request for request in requests if woff(request)]
    return {'requests': len(requests), 'bytes': sum(request.get('encoded', 0) for request in requests),
            'fontRequests': len(files), 'fontBytes': sum(request.get('encoded', 0) for request in files),
            'cachedFonts': sum(request.get('encoded') == 0 for request in files),
            'fontCssBytes': sum(request.get('encoded', 0) for request in requests if request['url'].endswith('/faces.css')),
            'failed': sum(bool(request.get('error') and not request.get('canceled') or request.get('status', 0) >= 400)
                          for request in requests)}


def paints(data):
    time = next((event['ms'] for event in data['paints'] if event['name'] == 'first-contentful-paint'), None)
    transfers = [row for row in data['fontResources'] if row['url'].endswith('.woff2')]
    return {'fcp': time, 'lcp': data['lcp'][-1]['ms'] if data['lcp'] else None, 'cls': data['cls'],
            'fontFirstMs': min((r['end'] for r in transfers), default=None),
            'fontLastMs': max((r['end'] for r in transfers), default=None)}


def utilization(row, maps):
    loaded = {r['url'].split('/')[-1] for r in row['requests'] if woff(r)}
    if not loaded or not loaded <= set(maps):
        return {}
    demanded = {int(cp, 16) for cp in row['data']['text']}
    available = set().union(*(maps[name] for name in loaded))
    intersections = [len(maps[name] & demanded) for name in loaded]
    return {'usedCodepoints': len(available & demanded), 'requestedCodepoints': len(available),
            'rangeUtilizationPct': len(available & demanded) * 100 / len(available),
            'perPackMatchedMedian': median(intersections)}


def rows_for(row, maps):
    if row['type'] == 'navigation':
        yield row['cache'], {**network(row['requests']), **paints(row['data']), **utilization(row, maps)}
    if row['type'] == 'interaction':
        for step in [{'name': 'initial', 'next': row['initial']}, *row['steps']]:
            name = step['name']
            requests = [request for request in row['requests'] if request['phase'] == name]
            data = network(requests)
            if step.get('next'):
                data.update(paints(step['next']))
            if step.get('readyMs') is not None:
                data.update(readyMs=step['readyMs'], throughPaintMs=step.get('throughPaintMs'),
                            inputMs=max((event['duration'] for event in step['events']), default=None))
            yield name, data


def summarize(path, maps):
    groups = defaultdict(list)
    failures = []
    for line in path.open():
        row = json.loads(line)
        if row.get('type') == 'environment':
            continue
        if row.get('type') == 'error':
            failures.append(row)
            continue
        if 'lhr' in row:
            audits = row['lhr']['audits']
            groups[row['key']].append({key: audits[key].get('numericValue') for key in (
                'first-contentful-paint', 'largest-contentful-paint', 'cumulative-layout-shift', 'total-blocking-time')})
            continue
        for name, values in rows_for(row, maps):
            groups['/'.join((row['device'], row['network'], row['scenario'], name))].append(values)
    return {'errors': failures, 'groups': {
        key: {metric: spread([row[metric] for row in values if row.get(metric) is not None])
              for metric in values[0]} for key, values in groups.items()
    }}


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('work', type=Path)
    args = cli.parse_args()
    work = args.work
    directories = {'baseline': Path('labs/typography/fonts/v1.530'),
                   'frequency': work / 'frequency', 'cooccurrence': work / 'cooccurrence'}
    material = {key: font_stats(directory) for key, directory in directories.items()}
    result = {'assets': {key: stats for key, (_, stats) in material.items()}, 'runs': {}}
    for area in ('bench', 'published', 'interactions', 'loading', 'fallback', 'upgrade-release', 'lighthouse'):
        for source in sorted((work / area).glob('*/*.jsonl')):
            variant = source.parent.name
            maps = material.get(variant, material['cooccurrence'])[0]
            result['runs'][f'{area}/{variant}'] = summarize(source, maps)
    print(json.dumps(result, indent=2, ensure_ascii=False))
