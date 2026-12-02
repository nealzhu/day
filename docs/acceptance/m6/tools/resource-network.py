"""Read-only production/CDN probes. No cookies, purge or production writes."""
import argparse
import hashlib
import json
import re
import socket
import subprocess
import tempfile
from datetime import datetime, timezone
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--proxy', help='Explicit local HTTP proxy, when available')
parser.add_argument('--samples', type=int, default=5)
parser.add_argument('--interface', help='Bind directly to an interface using public DNS records')
parser.add_argument('--resolve', action='append', default=[], metavar='HOST:443:IP')
parser.add_argument('--navigation-only', action='store_true')
parser.add_argument('--release-check', action='store_true', help='Compare current and retained production releases')
parser.add_argument('--cache-only', action='store_true')
parser.add_argument('--paths', type=Path, help='Paths observed in production browser interactions')
parser.add_argument('--out', required=True, type=Path)
args = parser.parse_args()
args.out.parent.mkdir(parents=True, exist_ok=True)

production = 'https://qians.day'
previous = 'https://2a5d7af3.qians-day.pages.dev'
current = 'https://14bea6c2.qians-day.pages.dev'
cdn = 'https://site-cdn.qians.day'
font = cdn + '/fonts/lxgw-wenkai/v1.530-r1/'
homes = {'previous-pages': previous + '/', 'current-pages': current + '/',
         'production': production + '/'}
headers = {'age', 'access-control-allow-origin', 'alt-svc', 'cache-control', 'cf-cache-status',
           'cf-ray', 'content-encoding', 'content-length', 'content-type', 'etag', 'last-modified',
           'server-timing', 'timing-allow-origin', 'vary', 'x-robots-tag'}


def save(row):
    with args.out.open('a') as out:
        out.write(json.dumps(row, ensure_ascii=False) + '\n')


def route_flags(mode):
    if mode == 'explicit-proxy':
        return ['--noproxy', '', '--proxy', args.proxy]
    if mode == 'bound-interface':
        return ['--noproxy', '*', '--interface', args.interface,
                *[flag for value in args.resolve for flag in ('--resolve', value)]]
    return ['--noproxy', '*']


def request(label, url, mode, sample, *, encoding='identity', validator=None,
            origin=None, http1=False):
    when = datetime.now(timezone.utc).isoformat()
    with tempfile.TemporaryDirectory() as scratch:
        body, head = Path(scratch, 'body'), Path(scratch, 'headers')
        cmd = ['curl', '-q', '-sS', '--connect-timeout', '8', '--max-time', '12',
               '--http1.1' if http1 else '--http2', '-D', str(head), '-o', str(body),
               '-w', '%{json}', '-H', 'Accept-Encoding: ' + encoding]
        cmd += route_flags(mode)
        if origin:
            cmd += ['-H', 'Origin: ' + origin]
        if validator:
            cmd += ['-H', validator]
        run = subprocess.run(cmd + [url], text=True, capture_output=True, check=False)
        values = json.loads(run.stdout or '{}')
        received = {}
        if head.exists():
            for name, value in re.findall(r'^([\w-]+): *([^\r\n]*)', head.read_text(), re.M):
                if name.lower() in headers:
                    received[name.lower()] = value
        payload = body.read_bytes() if body.exists() else b''
        row = {'when': when, 'label': label, 'url': url, 'mode': mode, 'sample': sample,
               'requested_encoding': encoding, 'validator': validator, 'origin': origin,
               'requested_protocol': 'h1' if http1 else 'h2', 'exit': run.returncode,
               'error': run.stderr.strip(), 'headers': received,
               'body_sha256': hashlib.sha256(payload).hexdigest() if payload else None}
        row.update({k: values.get(k) for k in (
            'http_code', 'http_version', 'http_connect', 'remote_ip', 'size_download',
            'time_namelookup', 'time_connect', 'time_appconnect', 'time_pretransfer',
            'time_starttransfer', 'time_total', 'ssl_verify_result')})
        save(row)
        return row, payload


modes = (
    ['bound-interface'] if args.interface else
    ['no-explicit-proxy'] + (['explicit-proxy'] if args.proxy else [])
)
if args.release_check:
    for mode in modes:
        for label, url in homes.items():
            for suffix in ('', 'comments/theme.css', 'pagefind/pagefind-entry.json'):
                row, body = request('release-' + label, url + suffix, mode, 1)
                if row['http_code'] == 200 and not row['exit']:
                    links = sorted(set(re.findall(r'/fonts/lxgw-wenkai/[a-zA-Z0-9.-]+/faces\.css', body.decode(errors='replace'))))
                    if links:
                        save({'kind': 'release-links', 'mode': mode, 'url': url + suffix, 'font_css_paths': links})
        for revision in ('v1.530', 'v1.530-r1'):
            for origin in (production, 'https://giscus.app'):
                request('release-faces', cdn + '/fonts/lxgw-wenkai/' + revision + '/faces.css', mode, 1, origin=origin)
    raise SystemExit(0)

for host in [production, cdn, previous, current]:
    hostname = host.split('//')[1]
    try:
        addresses = sorted({r[4][0] for r in socket.getaddrinfo(hostname, 443, type=socket.SOCK_STREAM)})
        save({'dns': hostname, 'source': 'system getaddrinfo', 'answers': addresses})
    except OSError as error:
        save({'dns': hostname, 'source': 'system getaddrinfo', 'error': str(error)})

for sample in range(1, 1 if args.cache_only else args.samples + 1):
    for mode in modes[::1 if sample % 2 else -1]:
        keys = list(homes)[::1 if sample % 2 else -1]
        for label in keys:
            request(label, homes[label], mode, sample, encoding='br')
        request('faces-handshake', font + 'faces.css', mode, sample, encoding='br', origin=production)
        request('production-h1', production + '/', mode, sample, encoding='gzip', http1=True)

for mode in modes:
    # Trace includes the client IP. Persist only PoP and protocol fields.
    cmd = ['curl', '-q', '-sS', '--max-time', '10']
    cmd += route_flags(mode)
    for host in [production, cdn]:
        trace = subprocess.run(cmd + [host + '/cdn-cgi/trace'], capture_output=True, text=True)
        fields = dict(re.findall(r'^(colo|http|tls|warp)=(.*)$', trace.stdout, re.M))
        save({'trace': host, 'mode': mode, 'exit': trace.returncode, 'fields': fields})
    if args.navigation_only:
        continue
    row, html = request('discover-production', production + '/', mode, 1)
    assets = sorted(set(re.findall(r'''(?:href|src)=["'](/_astro/[^"']+\.(?:m?js|css))["']''', html.decode(errors='replace'))))
    targets = {
        'html': production + '/', 'faces': font + 'faces.css',
        'woff2': font + '3cc47b4413783b448946.woff2',
        'webp': cdn + '/site/card-placeholder-ffdf4a3ffd68.webp',
        'pagefind-entry': production + '/pagefind/pagefind.js',
        'pagefind-manifest': production + '/pagefind/pagefind-entry.json',
        'giscus-theme': production + '/comments/theme.css',
        **{Path(path).name: production + path for path in assets},
    }
    for path in args.paths.read_text().splitlines() if args.paths else []:
        url = production + path
        if path.startswith(('/_astro/', '/pagefind/')) and url not in targets.values():
            targets[Path(path).name] = url
    for label, url in targets.items():
        selected_origin = 'https://giscus.app' if label == 'giscus-theme' else production if url.startswith(font) else None
        for encoding in ('identity', 'gzip', 'br'):
            first, _ = request(label, url, mode, 1, encoding=encoding, origin=selected_origin)
            etag = first['headers'].get('etag')
            last_modified = first['headers'].get('last-modified')
            validator = ('If-None-Match: ' + etag) if etag else ('If-Modified-Since: ' + last_modified) if last_modified else None
            if encoding == 'br':
                request(label, url, mode, 2, encoding=encoding, origin=selected_origin)
                if validator:
                    request(label, url, mode, 3, encoding=encoding, validator=validator, origin=selected_origin)
    for name in ('faces.css', '3cc47b4413783b448946.woff2'):
        request('giscus-cors', font + name, mode, 1, encoding='br', origin='https://giscus.app')
