"""Compare all ordinary Unicode glyph outlines and advances with the pinned TTF."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import re

from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont


def outlines(font):
    glyphs = font.getGlyphSet()
    advances = font['hmtx'].metrics
    vertical = font['vmtx'].metrics
    cmap = font.getBestCmap()
    result = {}
    for cp, glyph_name in cmap.items():
        pen = DecomposingRecordingPen(glyphs)
        glyphs[glyph_name].draw(pen)
        result[cp] = (sha256(repr(pen.value).encode()).digest(), advances[glyph_name], vertical[glyph_name])
    return result


def selectors(font):
    return sum(len(set(pairs)) for table in font['cmap'].tables if table.format == 14 for pairs in table.uvsDict.values())


def inspect(directory, original):
    cmap = {}
    other = Counter()
    css = (directory / 'faces.css').read_text(encoding='utf-8')
    for filename in re.findall(r'url\("\./([a-f0-9]+\.woff2)"\)', css):
        with TTFont(directory / filename) as face:
            other['variation_sequences'] += selectors(face)
            cmap.update(outlines(face))
    differences = {'outline': [], 'horizontal_metrics': [], 'vertical_metrics': []}
    for cp in sorted(original.keys() & cmap.keys()):
        for label, before, after in zip(differences, original[cp], cmap[cp]):
            if before != after:
                differences[label].append(f'U+{cp:X}')
    return {'cmap': len(cmap), 'missing': sorted(original.keys() - cmap.keys()),
            'extra': sorted(cmap.keys() - original.keys()), 'variationSequences': other['variation_sequences'],
            'differences': {key: {'count': len(points), 'first': points[:20]} for key, points in differences.items()}}


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('upstream', type=Path)
    cli.add_argument('directories', nargs='+', type=Path)
    args = cli.parse_args()
    with TTFont(args.upstream) as font:
        original = outlines(font)
        upstream = {'cmap': len(original), 'variationSequences': selectors(font)}
    print(json.dumps({'upstream': upstream, **{directory.name: inspect(directory, original)
                                              for directory in args.directories}}, indent=2))
