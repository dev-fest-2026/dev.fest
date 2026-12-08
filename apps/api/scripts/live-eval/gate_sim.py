"""EXPERIMENT: when would the pixel heartbeat look at a recorded clip? Port of the web's change.ts
(motion, changedShare) and schedule.ts nextLook() with the Live observer's pacing. Approximations:
frames are 2 fps (the browser samples every 0.4 s); periodic looks never back off (phases are
unknown offline); no CONFIRM looks. Output: JSON list of {t, trigger} on stdout.

  python gate_sim.py <frames_dir> [--min-gap 3] [--periodic 10] [--moving 6] [--still 1.5]
"""
import json, os, sys
import numpy as np
from PIL import Image

W, H, MAX_SHIFT, STRONG = 64, 48, 3, 30
CHANGE_SHARE, MOTION_LEVEL = 0.005, 8


def thumb(path):
    return np.asarray(Image.open(path).convert('L').resize((W, H), Image.BILINEAR), dtype=np.float32)


def motion(a, b):
    return float(np.abs(a - b).mean())


def changed_share(a, b):
    off = b.mean() - a.mean()
    core = a[MAX_SHIFT:H - MAX_SHIFT, MAX_SHIFT:W - MAX_SHIFT]
    best = None
    for dy in range(-MAX_SHIFT, MAX_SHIFT + 1):
        for dx in range(-MAX_SHIFT, MAX_SHIFT + 1):
            sh = b[MAX_SHIFT + dy:H - MAX_SHIFT + dy, MAX_SHIFT + dx:W - MAX_SHIFT + dx]
            n = int((np.abs(sh - core - off) > STRONG).sum())
            best = n if best is None else min(best, n)
    return best / core.size


def main():
    d = sys.argv[1]
    a = dict(zip(sys.argv[2::2], map(float, sys.argv[3::2])))
    min_gap, periodic, moving_ms, still = a.get('--min-gap', 3), a.get('--periodic', 10), a.get('--moving', 6), a.get('--still', 1.5)
    files = sorted(f for f in os.listdir(d) if f.endswith('.jpg'))
    looks, prev, observed, last_look, last_motion = [], None, None, 0.0, -1e9
    for f in files:
        t = int(f[:5]) / 10
        cur = thumb(os.path.join(d, f))
        if prev is not None and motion(cur, prev) > MOTION_LEVEL:
            last_motion = t
        prev = cur
        if observed is None:
            observed = cur  # baseline when the camera opens: no look for the first picture
            continue
        since = t - last_look
        if since < min_gap:
            continue
        is_moving = t - last_motion < still
        trigger = None
        if not is_moving:
            if changed_share(observed, cur) > CHANGE_SHARE:
                trigger = 'CHANGE'
            elif periodic > 0 and since >= periodic:
                trigger = 'PERIODIC'
        elif moving_ms > 0 and since >= max(moving_ms, min_gap):
            trigger = 'MOVING'
        if trigger:
            looks.append({'t': t, 'trigger': trigger, 'moving': is_moving})
            last_look, observed = t, cur
    print(json.dumps(looks))


if __name__ == '__main__':
    main()
