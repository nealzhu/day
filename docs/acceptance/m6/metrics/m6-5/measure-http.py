"""Reproduce the four immutable/public GET targets used in the M6.5 report."""
import argparse
import json
import re
import subprocess
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

parser = argparse.ArgumentParser()
parser.add_argument('mode', choices=['curl', 'globalping'])
parser.add_argument('--proxy', help='Add an explicit HTTP proxy in curl mode')
parser.add_argument('--api-proxy', help='Proxy used to submit and retrieve API jobs only')
parser.add_argument('--mobile-asn', type=int, default=9808)
parser.add_argument('--pin', help='Globalping measurement ID to reuse its listed probes')
parser.add_argument('--samples', type=int, default=5)
parser.add_argument('--asset', choices=['html', 'font-css', 'woff2', 'webp'])
args = parser.parse_args()
targets = [line.split('\t') for line in Path(__file__).with_name('targets.tsv').read_text().splitlines()]
if args.asset:
    targets = [row for row in targets if row[0] == args.asset]
api = 'https://api.globalping.io/v1/measurements'
locations = [
    {'country': country, 'asn': asn}
    for country, asn in [('CN', 4134), ('CN', args.mobile_asn), ('CN', 4837), ('HK', 4760), ('SG', 18106)]
]
header_keys = {s.lower() for s in '''
    Age Cache-Control CF-Cache-Status CF-Ray Server-Timing Alt-Svc ETag
    Content-Type Content-Length Content-Encoding Access-Control-Allow-Origin Timing-Allow-Origin Vary
'''.split()}


def now():
    return datetime.now(timezone.utc).isoformat()


def headers_only(values):
    return {k.lower(): v for k, v in values.items() if k.lower() in header_keys}


def command(*options):
    return subprocess.run(['curl', '-q', '-sS', *options], capture_output=True, text=True)


def local(label, url, sample, proxy):
    with tempfile.TemporaryDirectory() as path:
        headers = Path(path, 'headers')
        route = ['--noproxy', '', '--proxy', proxy] if proxy else ['--noproxy', '*']
        result = command(*route, '--http2', '--connect-timeout', '8', '--max-time', '12',
                         '-H', 'Origin: https://qians.day', '-H', 'Accept-Encoding: br',
                         '-D', str(headers), '-o', '/dev/null', '-w', '%{json}', url)
        output = json.loads(result.stdout or '{}')
        values = dict(re.findall(r'^([\w-]+): *([^\r\n]*)', headers.read_text(), re.M)) if headers.exists() else {}
    fields = ('http_code', 'http_version', 'http_connect', 'remote_ip', 'size_download',
              'time_namelookup', 'time_connect', 'time_appconnect', 'time_starttransfer', 'time_total')
    return {'route': 'explicit-proxy' if proxy else 'no-explicit-proxy', 'exit': result.returncode,
            'error': result.stderr.strip(), 'headers': headers_only(values), **{k: output.get(k) for k in fields}}


def globalping(label, url, sample):
    parsed = urlsplit(url)
    route = ['--noproxy', '', '--proxy', args.api_proxy] if args.api_proxy else []
    payload = {'type': 'http', 'target': parsed.hostname, 'locations': args.pin or locations,
               'measurementOptions': {'protocol': 'HTTP2',
                   'request': {'method': 'GET', 'path': parsed.path, 'headers': {'Origin': 'https://qians.day'}}}}
    create = command(*route, '--max-time', '18', '--fail-with-body', '-H', 'Content-Type: application/json',
                     '-d', json.dumps(payload), api)
    if create.returncode:
        return {'request': payload, 'submitError': create.stderr.strip(), 'body': create.stdout}
    submitted = json.loads(create.stdout)
    measurement = f"{api}/{submitted['id']}"
    polls = []
    for _ in range(12):
        result = command(*route, '--max-time', '5', '--fail-with-body', measurement)
        if result.returncode:
            polls.append({'exit': result.returncode, 'error': result.stderr.strip(), 'body': result.stdout})
        else:
            data = json.loads(result.stdout)
            if data.get('status') == 'finished':
                for item in data['results']:
                    response = item['result']
                    raw = response.pop('rawOutput', '') or ''
                    response['statusLine'] = next((line for line in raw.splitlines() if 'HTTP/' in line), '')
                    if response.get('status') != 'finished':
                        response['rawFailure'] = raw
                    response.pop('rawBody', None)
                    response.pop('rawHeaders', None)
                    response['headers'] = headers_only(response.get('headers') or {})
                return {'request': payload, 'pollErrors': polls, **data}
        time.sleep(2)
    return {'request': payload, **submitted, 'pollErrors': polls, 'status': 'poll-timeout'}


def emit(label, url, sample, proxy=None):
    started = now()
    if args.mode == 'curl':
        row = local(label, url, sample, proxy)
    else:
        row = globalping(label, url, sample)
    print(json.dumps({'started': started, 'label': label, 'url': url, 'sample': sample, **row}), flush=True)


for sample in range(1, args.samples + 1):
    if args.mode == 'curl':
        routes = [None, args.proxy] if args.proxy else [None]
        for route in routes[::1 if sample % 2 else -1]:
            for label, url in targets:
                emit(label, url, sample, route)
    else:
        # One request per probe at a time. Keep order alternating across rounds.
        for label, url in targets[::1 if sample % 2 else -1]:
            emit(label, url, sample)
