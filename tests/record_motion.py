"""Record actual production canvas frames, never a second animation simulation.

    PYTHONPATH="$PI_SCRATCH_DIR/qa-python" /opt/homebrew/bin/python3 tests/record_motion.py
    ... tests/record_motion.py --clips transform-side,run-front
    ... tests/record_motion.py --clips wave --views side

Shared overrides: VIEWER_URL, CHROME, MOTION_OUT (optional parent), MOTION_TIMEOUT_MS,
MOTION_HEADLESS, KEEP_TEST_MEDIA=1 to retain this run. Recorder overrides: FFMPEG, FFPROBE, MOTION_CLIPS,
MOTION_VIEWS, MOTION_CRF (18), MOTION_PRESET (medium), MOTION_RECORD_SPEED (1).
The fixed 960x720 canvas is rendered by viewer.step(1/24, input). Fourfold slow
clips use setpts on the encoded original; no generated in-between poses/frames.
"""
import argparse
import asyncio
import base64
import hashlib
import io
import json
import os
import shutil
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

# Importing the shared API probe must not add __pycache__ files to the repository.
sys.dont_write_bytecode = True
from motion_contract import URL, launch_options, ready, capture_url
from qa_output import TestOutput

OUT = None
FPS = 24
SIZE = (960, 720)
FFMPEG = os.environ.get('FFMPEG', '/opt/homebrew/bin/ffmpeg')
FFPROBE = os.environ.get('FFPROBE', str(Path(FFMPEG).with_name('ffprobe')))
ACTIONS = ('transform', 'wave', 'walk', 'run', 'punch')
VIEWS = ('front', 'side')
CSS = '''
html,body{margin:0!important;padding:0!important;width:960px!important;height:720px!important;overflow:hidden!important}
header,aside,footer,.stage-label,.stage-hint{display:none!important}
main{display:block!important;margin:0!important;padding:0!important}
#stage{position:fixed!important;inset:0 auto auto 0!important;width:960px!important;height:720px!important;min-width:960px!important;min-height:720px!important;max-width:960px!important;max-height:720px!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important}
#stage canvas{display:block!important;width:960px!important;height:720px!important}
'''

# Capture occurs synchronously after the production step/render. WebGL's default
# non-preserved drawing buffer can be cleared at the next browser task boundary.
CAPTURE = r'''({dt,input})=>{
  const v=window.viewer;v.step(dt,input);
  const canvas=v.renderer.domElement,s=v.inspect();
  const data=canvas.toDataURL('image/jpeg',.92);
  return {jpeg:data.slice(data.indexOf(',')+1),time:s.time,action:s.action,mode:s.mode,progress:s.progress,
    root:v.root.position.toArray(),width:canvas.width,height:canvas.height};
}'''


def scratch_path(suffix):
    directory = os.environ.get('PI_SCRATCH_DIR') or tempfile.gettempdir()
    handle = tempfile.NamedTemporaryFile(prefix='motion-record-', suffix=suffix, dir=directory, delete=False)
    handle.close()
    return Path(handle.name)


def encoding_args():
    return ['-an', '-c:v', 'libx264', '-preset', os.environ.get('MOTION_PRESET', 'medium'),
            '-crf', os.environ.get('MOTION_CRF', '18'), '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-movflags', '+faststart']


async def command(*args, timeout=120):
    proc = await asyncio.create_subprocess_exec(*map(str, args), stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    try:
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout)
    except BaseException:
        if proc.returncode is None:
            proc.kill()
        await proc.wait()
        raise
    if proc.returncode:
        raise RuntimeError(f'{Path(str(args[0])).name} exit {proc.returncode}: {stderr.decode(errors="replace")[-5000:]}')
    return stdout


async def probe_video(path, frames, factor=1):
    data = json.loads(await command(FFPROBE, '-v', 'error', '-count_frames', '-select_streams', 'v:0',
                                    '-show_entries', 'stream=codec_name,pix_fmt,width,height,avg_frame_rate,nb_read_frames,duration:format=duration', '-of', 'json', path))
    stream = data.get('streams', [{}])[0]
    numerator, denominator = map(float, stream.get('avg_frame_rate', '0/1').split('/'))
    fps = numerator / denominator if denominator else 0
    duration = float(stream.get('duration') or data.get('format', {}).get('duration', 0))
    expected = frames / FPS * factor
    checks = {'h264': stream.get('codec_name') == 'h264', 'yuv420p': stream.get('pix_fmt') == 'yuv420p',
              'size': (stream.get('width'), stream.get('height')) == SIZE, 'fps': abs(fps - FPS) < .01,
              'duration': abs(duration - expected) <= 2 / FPS + .01,
              'decodedFrames': int(stream.get('nb_read_frames', 0)) >= frames}
    if not all(checks.values()):
        raise RuntimeError('Encoded video failed validation: ' + json.dumps({'checks': checks, 'stream': stream, 'expectedDuration': expected}))
    # Verify the MP4's moov precedes mdat, i.e. +faststart actually took effect.
    with path.open('rb') as handle:
        head = handle.read(min(path.stat().st_size, 1024 * 1024))
    if head.find(b'moov') < 0 or head.find(b'mdat') < 0 or head.find(b'moov') > head.find(b'mdat'):
        raise RuntimeError('MP4 faststart moov atom missing before mdat')
    return {'codec': stream['codec_name'], 'pixelFormat': stream['pix_fmt'], 'width': stream['width'],
            'height': stream['height'], 'fps': fps, 'duration': duration, 'decodedFrames': int(stream['nb_read_frames']), 'faststart': True}


def segments(action):
    if action == 'transform':
        return [(.3, None), (6.2, 1), (.4, None), (6.2, 0), (.3, None)]
    return [({'wave': 5, 'walk': 5, 'run': 5.5, 'punch': 3}[action], None)]


def frame_schedule(action):
    # Round cumulative boundaries, avoiding accumulated segment-duration error.
    elapsed, total, schedule = 0.0, 0, []
    for seconds, target in segments(action):
        elapsed += seconds
        end = round(elapsed * FPS)
        schedule.append({'startFrame': total, 'frames': end - total, 'transformTarget': target, 'nominalSeconds': seconds})
        total = end
    return schedule


def validate_jpeg(jpeg):
    from PIL import Image, ImageStat
    image = Image.open(io.BytesIO(jpeg)).convert('RGB')
    if image.size != SIZE:
        raise RuntimeError(f'Canvas backing size is {image.size}, expected {SIZE}; ResizeObserver must resize production renderer')
    thumb = image.resize((96, 72))
    if max(ImageStat.Stat(thumb).stddev) <= 5:
        raise RuntimeError('Canvas capture is blank/flat; frame must be captured in the same task as production render')


async def record_clip(page, action, view):
    name = f'{action}-{view}'
    print(f'RECORD {name} ({FPS}fps actual canvas)', flush=True)
    await page.evaluate('''o=>{const v=window.viewer;v.pause();v.reset(o);}''',
                        {'action': 'idle' if action == 'transform' else action, 'view': view,
                         'speed': float(os.environ.get('MOTION_RECORD_SPEED', '1')), 'transform': 0})
    initial = await page.evaluate('''()=>{const v=window.viewer;return {inspect:v.inspect(),root:v.root.position.toArray(),camera:v.camera.position.toArray(),target:v.controls.target.toArray()};}''')
    if abs(initial['inspect']['time']) > 1e-8:
        raise RuntimeError('reset() did not reset deterministic motion time to zero')
    temporary = scratch_path('.mp4')
    proc = None
    stderr_task = None
    count, telemetry, hashes, encoded = 0, [], set(), None
    schedule = frame_schedule(action)
    try:
        proc = await asyncio.create_subprocess_exec(FFMPEG, '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
                                                    '-f', 'image2pipe', '-vcodec', 'mjpeg', '-framerate', str(FPS), '-i', 'pipe:0',
                                                    '-vf', 'scale=in_range=full:out_range=limited,format=yuv420p',
                                                    *encoding_args(), '-r', str(FPS), str(temporary),
                                                    stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
        stderr_task = asyncio.create_task(proc.stderr.read())
        for segment in schedule:
            target = segment['transformTarget']
            if target is not None:
                await page.evaluate('(t)=>window.viewer.setTransformTarget(t)', target)
            for _ in range(segment['frames']):
                frame = await page.evaluate(CAPTURE, {'dt': 1 / FPS, 'input': {'forward': action in ('walk', 'run'), 'back': False, 'left': False, 'right': False}})
                jpeg = base64.b64decode(frame.pop('jpeg'), validate=True)
                if count % FPS == 0:
                    validate_jpeg(jpeg)
                hashes.add(hashlib.sha256(jpeg).hexdigest())
                proc.stdin.write(jpeg)
                await asyncio.wait_for(proc.stdin.drain(), 30)
                telemetry.append({'frame': count, **frame})
                count += 1
                if count % (FPS * 2) == 0:
                    print(f'  {name}: {count} frames / {count / FPS:.2f}s', flush=True)
            # Never silently save a half-finished transform if duration changes.
            if target is not None:
                expected_mode = 'truck' if target == 1 else 'robot'
                if telemetry[-1]['mode'] != expected_mode or abs(telemetry[-1]['progress'] - target) > 1e-6:
                    raise RuntimeError(f'{name}: production transform did not reach {expected_mode} in {segment["nominalSeconds"]}s')
        proc.stdin.close()
        await asyncio.wait_for(proc.wait(), 120)
        stderr = await stderr_task
        if proc.returncode:
            raise RuntimeError('ffmpeg encoder failed: ' + stderr.decode(errors='replace')[-5000:])
        if len(hashes) < min(12, count // 4):
            raise RuntimeError(f'{name}: only {len(hashes)} distinct actual frames; animation appears frozen')
        expected_time = count / FPS
        if abs(telemetry[-1]['time'] - expected_time) > 1e-5:
            raise RuntimeError(f'{name}: production time {telemetry[-1]["time"]} != deterministic time {expected_time}')
        if action in ('walk', 'run'):
            distance = sum((a - b) ** 2 for a, b in zip(initial['root'], telemetry[-1]['root'])) ** .5
            if distance <= .3:
                raise RuntimeError(f'{name}: forward input did not move the actual root')
        encoded = await probe_video(temporary, count)
        final = OUT / f'{name}.mp4'
        shutil.move(str(temporary), final)
        entry = {'name': name, 'filename': final.name, 'action': action, 'view': view, 'status': 'recorded',
                 'frames': count, 'uniqueCanvasFrames': len(hashes), 'fps': FPS, 'duration': count / FPS,
                 'initial': initial, 'lastFrame': telemetry[-1], 'schedule': schedule, 'encoding': encoded,
                 'source': 'production viewer.step(1/24,input) -> canvas.toDataURL(image/jpeg,.92) -> ffmpeg image2pipe',
                 'visualReview': 'pending parent review'}
        (OUT / f'{name}-frames.json').write_text(json.dumps({'clip': name, 'hz': FPS, 'frames': telemetry}, separators=(',', ':'), allow_nan=False) + '\n')
        print(f'SAVED {final.name}: {count} frames, {encoded["duration"]:.3f}s', flush=True)
        return entry
    finally:
        if proc is not None:
            if proc.returncode is None:
                if proc.stdin and not proc.stdin.is_closing():
                    proc.stdin.close()
                proc.kill()
                await proc.wait()
            if stderr_task is not None and not stderr_task.done():
                await stderr_task
        if temporary.exists():
            temporary.unlink()


async def slow_clip(entry):
    name = entry['name'] + '-slow'
    temporary = scratch_path('.mp4')
    try:
        await command(FFMPEG, '-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i', OUT / entry['filename'],
                      '-vf', 'setpts=4*PTS', '-r', FPS, '-fps_mode', 'cfr', *encoding_args(), temporary)
        # ffmpeg's last source frame has no following timestamp. tpad holds only
        # that recorded frame, then -t fixes the precise 4x duration if needed.
        expected = entry['frames'] / FPS * 4
        try:
            encoded = await probe_video(temporary, entry['frames'], factor=4)
        except RuntimeError:
            await command(FFMPEG, '-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i', OUT / entry['filename'],
                          '-vf', 'setpts=4*PTS,tpad=stop_mode=clone:stop_duration=0.125', '-t', f'{expected:.8f}',
                          '-r', FPS, '-fps_mode', 'cfr', *encoding_args(), temporary)
            encoded = await probe_video(temporary, entry['frames'], factor=4)
        final = OUT / f'{name}.mp4'
        shutil.move(str(temporary), final)
        print(f'SAVED {final.name}: 4x recorded-video slow playback', flush=True)
        return {'name': name, 'filename': final.name, 'status': 'recorded', 'source': entry['filename'],
                'filter': 'setpts=4*PTS (recorded frames duplicated at 24fps; no interpolation)',
                'fps': FPS, 'duration': encoded['duration'], 'encoding': encoded, 'visualReview': 'pending parent review'}
    finally:
        if temporary.exists():
            temporary.unlink()


async def contact_sheet(entry):
    from PIL import Image, ImageDraw
    duration = entry['duration']
    sheet = Image.new('RGB', (4 * 320, 2 * 266), '#191b1c')
    draw = ImageDraw.Draw(sheet)
    for i in range(8):
        time = (duration - 1 / FPS) * i / 7
        png = await command(FFMPEG, '-hide_banner', '-loglevel', 'error', '-nostdin', '-ss', f'{time:.6f}',
                            '-i', OUT / entry['filename'], '-frames:v', '1', '-vf', 'scale=320:240', '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1')
        image = Image.open(io.BytesIO(png)).convert('RGB')
        x, y = (i % 4) * 320, (i // 4) * 266
        sheet.paste(image, (x, y))
        draw.text((x + 8, y + 245), f'{entry["name"]} | {time:.2f}s', fill='#eeeeee')
    filename = entry['name'] + '-contact.png'
    sheet.save(OUT / filename)
    return filename


def choose_clips(raw, views):
    result = []
    for token in raw.split(','):
        token = token.strip().removesuffix('.mp4')
        if token in ('all', '*'):
            candidates = [(a, v) for a in ACTIONS for v in views]
        elif token in ACTIONS:
            candidates = [(token, v) for v in views]
        else:
            candidates = [(a, v) for a in ACTIONS for v in VIEWS if token == f'{a}-{v}']
        if not candidates:
            raise ValueError(f'Unknown clip {token!r}; use all, an action name, or action-front/action-side')
        for candidate in candidates:
            if candidate not in result:
                result.append(candidate)
    return result


def save_manifest(manifest):
    (OUT / 'recording-manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2, allow_nan=False) + '\n')


async def main(args):
    global OUT
    with TestOutput('MOTION_OUT', 'motion-recording') as output:
        OUT = output.path
        return await _run(args)


async def _run(args):
    from playwright.async_api import async_playwright
    chosen = choose_clips(args.clips, args.views.split(','))
    manifest_path = OUT / 'recording-manifest.json'
    manifest = {'generatedAt': datetime.now(timezone.utc).isoformat(), 'url': URL, 'fps': FPS, 'canvas': list(SIZE),
                'requested': [f'{a}-{v}' for a, v in chosen], 'status': 'recording',
                'visualReview': 'REQUIRED: parent must inspect videos; automatic encoding checks do not approve motion quality.',
                'clips': [], 'failures': [], 'browserErrors': [], 'resourceFailures': []}
    try:
        await command(FFMPEG, '-version')
        await command(FFPROBE, '-version')
        async with async_playwright() as p:
            browser = await p.chromium.launch(**launch_options())
            try:
                page = await browser.new_page(viewport={'width': SIZE[0], 'height': SIZE[1]}, device_scale_factor=1)
                page.on('pageerror', lambda e: manifest['browserErrors'].append(str(e)))
                page.on('console', lambda m: manifest['browserErrors'].append(m.text) if m.type == 'error' else None)
                page.on('response', lambda r: manifest['resourceFailures'].append(f'{r.status} {r.url}') if r.status >= 400 else None)
                page.on('requestfailed', lambda r: manifest['resourceFailures'].append(f'{r.failure} {r.url}'))
                api = await ready(page, capture_url(URL))
                if not await page.evaluate('viewer.renderer.getContext().getContextAttributes().preserveDrawingBuffer'):
                    raise RuntimeError('Recorder URL did not enable the preserved capture buffer')
                manifest['api'] = {'ok': api['ok'], 'missing': api['missing'], 'parts': api.get('parts')}
                if not api['ok']:
                    raise RuntimeError('Required single continuous rig API missing: ' + '; '.join(api['missing']))
                await page.evaluate('window.viewer.pause()')
                await page.add_style_tag(content=CSS)
                await page.wait_for_function('''()=>{const c=window.viewer.renderer.domElement;return c.clientWidth===960&&c.clientHeight===720&&c.width===960&&c.height===720;}''', timeout=10000)
                for action, view in chosen:
                    try:
                        entry = await record_clip(page, action, view)
                        manifest['clips'].append(entry)
                        if not args.no_contact_sheets:
                            entry['contactSheet'] = await contact_sheet(entry)
                        if action in ('transform', 'run'):
                            manifest['clips'].append(await slow_clip(entry))
                    except Exception as exc:
                        failure = {'clip': f'{action}-{view}', 'message': f'{type(exc).__name__}: {exc}'}
                        manifest['failures'].append(failure)
                        print('FAIL ' + json.dumps(failure, ensure_ascii=False), flush=True)
                    save_manifest(manifest)
            finally:
                await browser.close()
    except Exception as exc:
        failure = {'clip': 'startup', 'message': f'{type(exc).__name__}: {exc}'}
        manifest['failures'].append(failure)
        print('FAIL ' + json.dumps(failure, ensure_ascii=False), flush=True)
    failed = bool(manifest['failures'] or manifest['browserErrors'] or manifest['resourceFailures'])
    manifest['status'] = 'failed' if failed else 'recorded_pending_visual_review'
    save_manifest(manifest)
    if os.environ.get('KEEP_TEST_MEDIA') == '1':
        print(f'MANIFEST {manifest_path}', flush=True)
    else:
        print(f'MANIFEST {manifest_path.name} (temporary output is removed at exit)', flush=True)
    return 1 if failed else 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--clips', default=os.environ.get('MOTION_CLIPS', 'all'), help='comma-separated actions or complete clip names, e.g. transform-side,run-front')
    parser.add_argument('--views', default=os.environ.get('MOTION_VIEWS', 'front,side'), help='front,side or either one; applies to action/all clip selectors')
    parser.add_argument('--no-contact-sheets', action='store_true', help='skip eight-frame contact sheets; actual and slow MP4s are still recorded')
    args = parser.parse_args()
    if not args.views or set(args.views.split(',')) - set(VIEWS):
        parser.error('--views must contain front and/or side')
    try:
        choose_clips(args.clips, args.views.split(','))
    except ValueError as exc:
        parser.error(str(exc))
    sys.exit(asyncio.run(main(args)))
