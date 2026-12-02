"""Summarize the M6.3 CDP runs without imputing missing paints or bytes."""
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median
from urllib.parse import urlsplit

groups = defaultdict(list)


def distribution(values):
    values = [value for value in values if value is not None]
    if values:
        return {'n': len(values), 'median': median(values), 'min': min(values), 'max': max(values)}
    return {'n': 0}


for path in map(Path, sys.argv[1:]):
    for line in path.read_text().splitlines():
        row = json.loads(line)
        if row.get('type') == 'navigation':
            suite = row['suite'] + ('-16s' if row.get('observationWindowMs') == 16_000 else '')
            groups[(suite, row['path'], row['label'], row['cache'])].append(row)


def filename(request):
    return urlsplit(request['url']).path.rsplit('/', 1)[-1]


def is_custom(sighting):
    return any(font['isCustomFont'] and 'wenkai' in font['postScriptName'].lower() for font in sighting['fonts'])


def summarize(rows):
    metrics = defaultdict(list)
    errors = Counter()
    protocol = Counter()
    pops = Counter()
    css_status = Counter()
    failed_samples = nav_errors = timeouts = 0
    for row in rows:
        data = row.get('data', {})
        requests = row['requests']
        fcp = next((p['ms'] for p in data.get('paints', []) if p['name'] == 'first-contentful-paint'), None)
        lcp = (data.get('lcp') or [{}])[-1].get('ms')
        fonts = [req for req in requests if filename(req).endswith('.woff2')]
        covers = [req for req in requests if filename(req).endswith('.webp')]
        css = next((req for req in requests if filename(req) == 'faces.css'), {})
        doc = next((req for req in requests if req.get('type') == 'Document'), {})
        glyphs = row['glyphs']
        first = next((g['t'] for g in glyphs if is_custom(g)), None)
        fout = first - fcp if first is not None and fcp is not None and glyphs and not is_custom(glyphs[0]) else None
        font_events = data.get('fonts', [])
        font_end = max((event['ms'] for event in font_events if event['type'] == 'loadingdone' and event['faces']), default=None)
        if row.get('observationTimedOut') or any(event['type'] == 'loadingerror' for event in font_events):
            font_end = None
        nav_errors += 'error' in row
        timeouts += bool(row.get('observationTimedOut'))
        failed = bool(row.get('error') or row.get('observationTimedOut'))
        for req in requests:
            if req.get('type') == 'Document' and req.get('protocol'):
                protocol[req['protocol']] += 1
            if req.get('error') or (req.get('wireStatus') or req.get('status') or 0) >= 400:
                errors[req.get('cors', {}).get('corsError') or req.get('error') or str(req['status'])] += 1
                if not filename(req).startswith('favicon') or req.get('error') != 'net::ERR_ABORTED':
                    failed = True
        failed_samples += failed
        for key, req in [('html', doc), ('css', css)]:
            ray = (req.get('wireHeaders', {}) or req.get('headers', {})).get('cf-ray')
            if ray:
                pops[key + '/' + ray.rsplit('-', 1)[-1]] += 1
        if css:
            css_status[str(css.get('wireStatus', css.get('status', css.get('error'))))] += 1
        values = {'FCP': fcp, 'LCP': lcp, 'TTFB': data.get('nav', {}).get('responseStart'), 'CLS': data.get('cls'),
                  'firstWenKai': first, 'allUsedFonts': font_end, 'FOUTUpperBound': fout,
                  'WOFF2Requests': len(fonts), 'WOFF2Bytes': sum(r.get('encoded', 0) for r in fonts),
                  'WebPRequests': len(covers), 'allBytes': sum(r.get('encoded', 0) for r in requests),
                  'HTMLBytes': doc.get('encoded'), 'CSSBytes': css.get('encoded'),
                  'elements': data.get('dom', {}).get('elements'), 'entries': data.get('dom', {}).get('entries')}
        for metric, value in values.items():
            if data or metric in ('HTMLBytes', 'CSSBytes'):
                metrics[metric].append(value)
    return {'attempts': len(rows), 'failedSamples': failed_samples, 'navigationErrors': nav_errors,
            'observationTimeouts': timeouts, 'requestErrors': errors, 'protocol': protocol, 'pops': pops,
            'cssWireStatus': css_status, 'metrics': {key: distribution(values) for key, values in metrics.items()}}


print(json.dumps({'/'.join(key): summarize(rows) for key, rows in sorted(groups.items())}, ensure_ascii=False, indent=2))
