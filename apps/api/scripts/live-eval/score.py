"""EXPERIMENT: scores eval-live.mjs reports against frame-checked ground truth (GT below, checked on
contact sheets of the extracted frames). Prints one row per clip/arm/run.

  python score.py <reports.jsonl>...

States: per report and criterion (c1 thumb … c5 little), only at times outside action windows.
  falseSAT = SATISFIED for a finger that is down (or no hand at all): the error that leads to a
             wrong "looks done". NOT_VISIBLE is an abstention, never an error.
  guarded  = the same after the API's guardCriteria (negated evidence -> NOT_VISIBLE).
Actions: a marked action counts as named if a report in [start, end + 8 s] names the right finger
  in `change`; naming another finger = wrongFinger; a finger named with no action ending in the last
  8 s = falseAction. Delay = report time - action end.
falseReady: all five SATISFIED while fewer than five fingers are up.
"""
import json, re, sys
from collections import defaultdict

FINGER_RE = [('thumb', r'thumb'), ('index', r'index|pointer|first finger'), ('middle', r'middle'),
             ('ring', r'\bring\b'), ('little', r'little|pinky|smallest')]
GT = {
    'clip1-finger': {
        'absent_until': 8.2,
        'windows': [(8.2, 12.7), (15.3, 18.3), (20.2, 21.6), (26.7, 27.7)],
        'states': [(12.7, 15.3, {1, 2}), (18.3, 20.2, {1, 2, 3}), (21.6, 26.7, {1, 2, 3, 4}), (27.7, 999, {1, 2, 3, 4, 5})],
        'actions': [(8.2, 12.7, 'index'), (15.3, 18.3, 'middle'), (20.2, 21.6, 'ring'), (26.7, 27.7, 'little')],
    },
    'clip2-finger': {
        'absent_until': 3.2,
        'windows': [(3.2, 6.3), (10.08, 10.8), (17.93, 19.65), (33.26, 37.3), (51.41, 54.63), (66.19, 69.9), (83.13, 85.76)],
        'states': [(6.3, 17.93, set()), (19.65, 33.26, {1}), (37.3, 51.41, {1, 2}), (54.63, 66.19, {1, 2, 3}),
                   (69.9, 83.13, {1, 2, 3, 4}), (85.76, 999, {1, 2, 3, 4, 5})],
        'actions': [(17.93, 19.65, 'thumb'), (33.26, 37.3, 'index'), (51.41, 54.63, 'middle'), (66.19, 69.9, 'ring'), (83.13, 85.76, 'little')],
    },
    'clip3-camera': {'absent_until': 999, 'windows': [], 'states': [], 'actions': []},
    'clip4-slowcam': {'absent_until': 999, 'windows': [], 'states': [], 'actions': []},
}
NEG = re.compile(r"\b(not|no longer|isn't|aren't|cannot|can't|never)\b", re.I)


def gt_up(g, t):
    if t < g['absent_until']:
        return 'absent'
    if any(a <= t <= b for a, b in g['windows']):
        return None
    for a, b, up in g['states']:
        if a <= t < b:
            return up
    return None


def fingers_named(text):
    text = (text or '').lower()
    return [name for name, rx in FINGER_RE if re.search(rx, text)]


def score(clip, rows):
    g = GT[clip]
    s = defaultdict(float)
    ok = [r for r in rows if not r.get('missed')]
    s['reports'] = len(ok)
    s['missed'] = len(rows) - len(ok)
    s['latency'] = sum(r['latencyMs'] for r in ok) / max(1, len(ok))
    s['tokens'] = max([r.get('tokens') or 0 for r in ok] or [0])
    for r in ok:
        up = gt_up(g, r['clipT'])
        crit = {c['criterionId']: c for c in r['args'].get('criteria', [])}
        if up is None:
            continue
        upset = set() if up == 'absent' else up
        all_sat = True
        for i in range(1, 6):
            c = crit.get(f'c{i}')
            st = c['status'] if c else 'NOT_VISIBLE'
            guarded = 'NOT_VISIBLE' if st == 'SATISFIED' and NEG.search(c['evidence']) else st
            s['judged'] += 1
            if st == 'NOT_VISIBLE':
                s['abstain'] += 1
            elif (st == 'SATISFIED') == (i in upset):
                s['correct'] += 1
            if st == 'SATISFIED' and i not in upset:
                s['falseSAT'] += 1
            if guarded == 'SATISFIED' and i not in upset:
                s['falseSAT_guarded'] += 1
            if st != 'SATISFIED' and i in upset:
                s['missedSAT'] += 1
            all_sat &= st == 'SATISFIED'
        if all_sat and len(upset) < 5:
            s['falseReady'] += 1
    # actions
    delays = []
    for a, b, finger in g['actions']:
        hits = [r for r in ok if a <= r['clipT'] <= b + 8 and r['args'].get('change')]
        right = [r for r in hits if finger in fingers_named(r['args']['change'])]
        if right:
            s['actionsNamed'] += 1
            delays.append(right[0]['clipT'] - b)
        elif any(fingers_named(r['args']['change']) for r in hits):
            s['wrongFinger'] += 1
    s['actions'] = len(g['actions'])
    s['delay'] = sum(delays) / len(delays) if delays else float('nan')
    for r in ok:
        named = fingers_named(r['args'].get('change'))
        if named and not any(a - 1 <= r['clipT'] <= b + 8 for a, b, _ in g['actions'] + [(w[0], w[1], '') for w in g['windows']]):
            s['falseAction'] += 1
    return s


def summary(by):
    """Per clip and arm, summed over runs: rates a reader can compare directly."""
    agg = defaultdict(lambda: defaultdict(float))
    for (clip, arm, run), rows in by.items():
        s = score(clip, rows)
        a = agg[(clip, arm)]
        a['runs'] += 1
        for k, v in s.items():
            if k in ('latency', 'tokens', 'delay'):
                a[k + '_sum'] += 0 if v != v else v
                a[k + '_n'] += 0 if v != v else 1
            else:
                a[k] += v
    print('clip,arm,runs,actionsNamed,wrongFinger,falseAction,delay_s,stateAcc,abstainRate,falseSAT_per100,falseReady_per100reports,missedReports,latency_ms,tokens_per_run')
    for (clip, arm), a in sorted(agg.items()):
        answered = a['judged'] - a['abstain']
        mean = lambda k: a[k + '_sum'] / a[k + '_n'] if a[k + '_n'] else float('nan')
        print(f"{clip},{arm},{int(a['runs'])},{int(a['actionsNamed'])}/{int(a['actions'])},{int(a['wrongFinger'])},{int(a['falseAction'])},"
              f"{mean('delay'):.1f},{a['correct'] / answered if answered else float('nan'):.2f},{a['abstain'] / a['judged'] if a['judged'] else float('nan'):.2f},"
              f"{100 * a['falseSAT'] / a['judged'] if a['judged'] else 0:.1f},{100 * a['falseReady'] / a['reports'] if a['reports'] else 0:.1f},"
              f"{int(a['missed'])},{mean('latency'):.0f},{mean('tokens'):.0f}")


def main():
    by = defaultdict(list)
    paths = [p for p in sys.argv[1:] if not p.startswith('--')]
    for path in paths:
        clip = next(c for c in GT if c in path)
        for line in open(path):
            if line.strip():
                r = json.loads(line)
                by[(clip, r['arm'], r['run'])].append(r)
    if '--summary' in sys.argv:
        return summary(by)
    cols = ['reports', 'missed', 'latency', 'tokens', 'actionsNamed', 'actions', 'wrongFinger', 'falseAction', 'delay',
            'judged', 'correct', 'abstain', 'falseSAT', 'falseSAT_guarded', 'missedSAT', 'falseReady']
    print('clip,arm,run,' + ','.join(cols))
    for (clip, arm, run), rows in sorted(by.items()):
        s = score(clip, rows)
        print(f'{clip},{arm},{run},' + ','.join(f'{s[c]:.1f}' if isinstance(s[c], float) else str(s[c]) for c in cols))


if __name__ == '__main__':
    main()
