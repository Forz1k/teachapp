"""Measure visual changes against an explicit Coach Studio reference frame.
Install Pillow in the development environment; these tools ship no images or app code.
Only compare captures made with the same viewport, theme, browser, fonts and fixtures.
"""
from argparse import ArgumentParser
from pathlib import Path
import json
from PIL import Image, ImageChops

POINTS = ("01-hub", "02-roster", "03-profile", "04-live", "05-analytics",
          "06-training", "07-tactics", "08-ai", "09-media")


def inspect(expected, observed, threshold):
    if not expected.is_file() or not observed.is_file():
        return {"error": "missing frame"}
    with Image.open(expected) as a, Image.open(observed) as b:
        if a.size != b.size:
            return {"error": "different viewport", "reference": a.size, "observed": b.size}
        if a.width * a.height > 8_300_000:
            return {"error": "frame exceeds 8.3 megapixels"}
        channels = ImageChops.difference(a.convert("RGB"), b.convert("RGB")).split()
        delta = ImageChops.lighter(ImageChops.lighter(channels[0], channels[1]), channels[2])
        counts = delta.histogram()
        pixels = a.width * a.height
        changed = sum(counts[threshold + 1:])
        return {"viewport": a.size, "changed_fraction": round(changed / pixels, 6),
                "mean_max_channel_delta": round(sum(i * n for i, n in enumerate(counts)) / pixels, 3)}


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path, help="directory with fixed 1440-0x-* reference images")
    parser.add_argument("observed", type=Path, help="directory with current captured frames")
    parser.add_argument("--prefix", default="1440")
    parser.add_argument("--reference-ext", choices=("png", "webp"), default="webp")
    parser.add_argument("--observed-ext", choices=("png", "webp"), default="png")
    parser.add_argument("--threshold", type=int, default=14, choices=range(256), metavar="0..255")
    args = parser.parse_args()
    if not args.prefix or any(c not in "0123456789abcdefghijklmnopqrstuvwxyz-" for c in args.prefix):
        parser.error("prefix should be a safe frame prefix, e.g. 1440, light-390")
    result = {}
    for part in POINTS:
        frame = f"{args.prefix}-{part}"
        result[part] = inspect(args.reference / f"{frame}.{args.reference_ext}",
                               args.observed / f"{frame}.{args.observed_ext}", args.threshold)
    print(json.dumps({"threshold": args.threshold, "frames": result,
                      "meaning": "Triage only. Review change in context; not automated design approval."},
                     indent=2, ensure_ascii=False))
    return int(any("error" in item for item in result.values()))


if __name__ == "__main__":
    raise SystemExit(main())
