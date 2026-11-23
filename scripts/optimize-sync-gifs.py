"""Optimize only the existing sync GIFs; keep originals outside app. No previews or ZIPs."""
from pathlib import Path
from io import BytesIO
import hashlib
import json
import shutil
from PIL import Image, ImageChops, ImageStat

root = Path(__file__).resolve().parents[1]
assets = root / "app/assets"
backup = root / "archive/sync-animation-originals"
report = backup / "optimization.json"
if report.exists():
    raise SystemExit("Already optimized; inspect the saved report before rerunning.")

prepared = []
for path in sorted(assets.glob("sync-*.gif")):
    original = path.read_bytes()
    with Image.open(BytesIO(original)) as gif:
        original_size = gif.size
        loop = gif.info.get("loop")
        references, durations = [], []
        for index in range(gif.n_frames):
            gif.seek(index)
            rgba = gif.convert("RGBA")
            if rgba.getchannel("A").getextrema()[0] < 255:
                raise ValueError("Transparent GIF needs a separate preservation strategy: " + path.name)
            frame = rgba.convert("RGB")
            frame.thumbnail((224, 126), Image.Resampling.LANCZOS)
            references.append(frame)
            durations.append(gif.info.get("duration", 100))
    # Train one palette per animation, avoiding colour shifts between frames.
    samples = references[::max(1, len(references) // 12)]
    training = Image.new("RGB", (references[0].width, references[0].height * len(samples)))
    for index, frame in enumerate(samples):
        training.paste(frame, (0, index * frame.height))
    palette = training.quantize(colors=128, method=Image.Quantize.MEDIANCUT)
    frames = [frame.quantize(palette=palette, dither=Image.Dither.FLOYDSTEINBERG) for frame in references]
    output = BytesIO()
    options = dict(save_all=True, append_images=frames[1:], duration=durations, disposal=1, optimize=True)
    if loop is not None:
        options["loop"] = loop
    frames[0].save(output, format="GIF", **options)
    data = output.getvalue()
    if len(data) >= len(original):
        raise ValueError("No size saving: " + path.name)
    with Image.open(BytesIO(data)) as optimized:
        rendered, output_durations = [], []
        for index in range(optimized.n_frames):
            optimized.seek(index)
            rendered.append(optimized.convert("RGB"))
            output_durations.append(optimized.info.get("duration", 100))
        if len(rendered) < 2 or sum(output_durations) != sum(durations) or optimized.info.get("loop") != loop:
            raise ValueError("Animation timing/loop changed: " + path.name)
    # Check every original frame against the decoded output at the same time.
    cursor = 0
    source_time = output_time = 0
    errors = []
    for reference, duration in zip(references, durations):
        while cursor + 1 < len(rendered) and source_time >= output_time + output_durations[cursor]:
            output_time += output_durations[cursor]
            cursor += 1
        error = ImageStat.Stat(ImageChops.difference(reference, rendered[cursor])).rms
        errors.append(sum(error) / 3)
        source_time += duration
    if max(errors) > 22:
        raise ValueError("Decoded frame difference too high: " + path.name)
    prepared.append((path, original, data, {
        "name": path.name, "original_bytes": len(original), "optimized_bytes": len(data),
        "original_size": original_size, "optimized_size": references[0].size,
        "original_frames": len(references), "optimized_frames": len(rendered),
        "duration_ms": sum(durations), "loop": loop,
        "mean_rgb_rms_error_at_output_size": round(sum(errors) / len(errors), 3),
        "original_sha256": hashlib.sha256(original).hexdigest(),
        "optimized_sha256": hashlib.sha256(data).hexdigest()
    }))

backup.mkdir(parents=True, exist_ok=True)
for path, original, data, details in prepared:
    target = backup / path.name
    if target.exists():
        raise FileExistsError("Refusing to overwrite an original: " + str(target))
    if path.read_bytes() != original:
        raise ValueError("Asset changed during optimization: " + path.name)
    shutil.copy2(path, target)
    if target.read_bytes() != original:
        raise ValueError("Original backup verification failed: " + path.name)
    path.write_bytes(data)
results = [entry[3] for entry in prepared]
report.write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
print(json.dumps(results))
