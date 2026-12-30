// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The time bar: a slider over the history the api holds, from its earliest
// moment on the left to now on the right. Or over a window of it the reader
// has chosen, by marking out a stretch of the graph: then it runs from that
// stretch's start to its end, until the reader zooms out again.
//
// Tracking: the view is at now and follows it. Static: the view holds one
// moment. Moving the bar makes it static, and the view stays where it was
// put. The button does too, which holds the moment shown, and makes it
// tracking again, which glides the bar back to now.
//
// The bar's scale is linear unless the reader chooses logarithmic. The
// slider, its marks and the graph over it are all on the one scale.

import { useEffect, useMemo, useRef } from 'react';
import { timeSaid } from '../format';
import { hoursAtValue, scaleFor, valueAtHours } from '../timeline';
import type { ScaleKind } from '../timeline';
import type { Timeline } from '../types';
import { Segmented } from './Chrome';
import type { Option } from './Chrome';
import { TimeGraph } from './TimeGraph';

// How long the glide back to now takes, in milliseconds: a second for each
// week it has to come back over, and never less than a second.
const GLIDE_MS_A_WEEK = 1000;
const GLIDE_LEAST_MS = 1000;
const HOURS_A_WEEK = 168;

const SCALES: Option[] = [
  { id: 'linear', label: 'Lin' },
  { id: 'log', label: 'Log' },
];
const SCALES_SAID =
  'Linear: every hour is the same width. Logarithmic: recent time is stretched, so the last hour gets as much room as weeks further back.';

// A mark of the linear scale this near an end of the bar has no room beside
// that end's own on a narrow bar, and is not shown there.
const NEAR_THE_START = 0.17;
const NEAR_NOW = 0.87;

export interface TimeBarProps {
  // How long the stretch the bar covers is, in hours: the whole of history,
  // or a window of it.
  spanHours: number;
  // The moment shown, in hours before the bar's right-hand end. Zero is
  // that end, which is now unless the bar covers a window in the past.
  hoursAgo: number;
  // The reader put the bar at a moment: it is to be held there.
  onHours: (hours: number) => void;
  // The bar is on its way back to now, and has got this far.
  onGlide: (hours: number) => void;
  tracking: boolean;
  onTracking: (tracking: boolean) => void;
  // The bar's scale. Left out, it is linear.
  scale?: ScaleKind;
  // The reader chose a scale. Left out, no choice is offered.
  onScale?: (scale: ScaleKind) => void;
  // The tab's pods, score and deploys over history, drawn as a graph over
  // the slider. Left out or null, there is no graph. It needs the moment at
  // the bar's right-hand end, in milliseconds, to place anything.
  timeline?: Timeline | null;
  // The linear scale's dates are placed by it too. Left out, it is the
  // page's own clock.
  latestMs?: number;
  // Now, where the bar's right-hand end is not: a window in the past. Left
  // out, the bar ends at now.
  nowMs?: number;
  // The bar covers a window the reader chose, not the whole of history.
  windowed?: boolean;
  // The reader marked out a stretch of the graph to be the window: its two
  // ends, in hours before the bar's right-hand end, the further back first.
  // Left out, no stretch can be marked.
  onWindow?: (fromHours: number, toHours: number) => void;
  // The reader asked for the whole of history again.
  onWhole?: () => void;
  // What each environment is called, by its full name, for a deploy's words.
  environmentNames?: Record<string, string>;
}

export function TimeBar(props: TimeBarProps) {
  const { hoursAgo, tracking } = props;
  const kind: ScaleKind = props.scale || 'linear';
  const windowed = !!props.windowed;
  const endMs = props.latestMs === undefined ? Date.now() : props.latestMs;
  const endsNow = props.nowMs === undefined || props.nowMs - endMs < 1000;
  // The whole of history: the scale only changes when history grows by a
  // quarter of an hour, not with every moment that goes by, and its dates
  // are placed afresh each minute, as now moves on. A window is exactly
  // the stretch it is, to the moment.
  const quarterHours = Math.round(props.spanHours * 4);
  const minute = kind === 'linear' ? Math.floor(endMs / 60000) : 0;
  const spanHours = windowed ? props.spanHours : quarterHours / 4;
  const scaleEndMs = windowed ? endMs : minute * 60000;
  const scale = useMemo(
    () => scaleFor(kind, spanHours, scaleEndMs, { now: endsNow, whole: !windowed }),
    [kind, spanHours, scaleEndMs, endsNow, windowed],
  );
  const max = scale.max;
  const value = valueAtHours(scale, hoursAgo);

  const frame = useRef<number | null>(null);
  // What the glide back needs, as of the latest draw.
  const latest = useRef({ scale, value, onGlide: props.onGlide });
  latest.current = { scale, value, onGlide: props.onGlide };

  function cancelReturn() {
    if (frame.current !== null) {
      window.cancelAnimationFrame(frame.current);
      frame.current = null;
    }
  }

  // Glide from where the bar is to now. Arriving is what makes the view
  // follow now again, so a bar already there is told it has arrived. It
  // counts along the scale it began on, and says how far it has got in
  // hours, so a change of scale part way leaves it going.
  function returnToNow() {
    cancelReturn();
    const along = latest.current.scale;
    const top = along.max;
    const from = latest.current.value;
    const distance = top - from;
    if (distance <= 0) {
      latest.current.onGlide(0);
      return;
    }
    const weeks = hoursAtValue(along, from) / HOURS_A_WEEK;
    const duration = Math.max(GLIDE_LEAST_MS, weeks * GLIDE_MS_A_WEEK);
    let started: number | null = null;
    const step = (time: number) => {
      if (started === null) started = time;
      const progress = Math.min(1, (time - started) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const at = progress >= 1 ? top : Math.round(from + distance * eased);
      latest.current.onGlide(hoursAtValue(along, at));
      frame.current = progress < 1 ? window.requestAnimationFrame(step) : null;
    };
    frame.current = window.requestAnimationFrame(step);
  }

  useEffect(() => cancelReturn, []);

  function pickScale(next: ScaleKind) {
    if (props.onScale && next !== kind) props.onScale(next);
  }

  const disabled = scale.marks.length < 2;
  const ticks = scale.marks.slice().reverse();
  // How long ago the moment shown is, which for a window in the past is
  // further back than it is from the bar's right-hand end. A held moment is
  // not now, however lately it was held.
  const agoHours = hoursAgo + (endsNow || props.nowMs === undefined ? 0 : (props.nowMs - endMs) / 3600000);
  const said = tracking || agoHours >= 1 / 60 ? timeSaid(agoHours) : 'a moment ago';
  const graphed = !disabled && props.timeline && props.latestMs !== undefined ? props.timeline : null;

  return (
    <div className={'timebar' + (graphed ? ' has-graph' : '') + (windowed ? ' is-windowed' : '')}>
      <div className="timebar-in">
        <button
          type="button"
          className={'track-btn' + (tracking ? ' is-on' : '')}
          aria-pressed={tracking}
          title="Tracking: the view follows now. Static: it holds the moment shown. Moving the bar makes it static."
          onClick={() => {
            if (tracking) {
              cancelReturn();
              props.onTracking(false);
            } else {
              props.onTracking(true);
              // A bar that ends at now glides back to it. One that ends in
              // the past is moved to end at now, and there is nothing to
              // glide along.
              if (endsNow) returnToNow();
            }
          }}
        >
          {tracking ? 'Tracking' : 'Static'}
        </button>
        {props.onScale ? (
          // One word that flips where there is room for the longer of the
          // two, and both in short where there is not.
          <span className="scale-pick" title={SCALES_SAID}>
            <button
              type="button"
              className="scale-flip"
              aria-label={(kind === 'log' ? 'Logarithmic' : 'Linear') + ' scale. Change to ' + (kind === 'log' ? 'linear' : 'logarithmic') + '.'}
              onClick={() => pickScale(kind === 'log' ? 'linear' : 'log')}
            >
              {kind === 'log' ? 'Logarithmic' : 'Linear'}
            </button>
            <Segmented options={SCALES} current={kind} onPick={(id) => pickScale(id as ScaleKind)} />
          </span>
        ) : null}
        <div className="time-rail">
          {windowed && props.onWhole ? (
            <button type="button" className="zoom-out" title="Back to the whole of history" onClick={props.onWhole}>
              Zoom out
            </button>
          ) : null}
          {graphed ? (
            <TimeGraph
              timeline={graphed}
              scale={scale}
              latestMs={props.latestMs as number}
              hoursAgo={hoursAgo}
              environmentNames={props.environmentNames}
              onHours={(hours) => {
                cancelReturn();
                props.onHours(hours);
              }}
              onWindow={
                props.onWindow
                  ? (fromHours, toHours) => {
                      cancelReturn();
                      (props.onWindow as (fromHours: number, toHours: number) => void)(fromHours, toHours);
                    }
                  : undefined
              }
            />
          ) : null}
          <input
            className="dk-time"
            type="range"
            min={0}
            max={Math.max(max, 1)}
            step={1}
            value={disabled ? 1 : value}
            disabled={disabled}
            aria-label="Point in time shown"
            onPointerDown={cancelReturn}
            onChange={(event) => {
              cancelReturn();
              props.onHours(hoursAtValue(scale, Number(event.target.value)));
            }}
          />
          <div className="time-ticks">
            {disabled ? (
              <span className="time-tick is-first">no history yet</span>
            ) : (
              ticks.map((mark, index) => {
                const end = index === 0 ? ' is-first' : index === ticks.length - 1 ? ' is-last' : '';
                const crowded = !end && scale.kind === 'linear' && (mark.place < NEAR_THE_START || mark.place > NEAR_NOW);
                return (
                  <button
                    key={mark.hoursAgo}
                    type="button"
                    className={'time-tick' + end + (crowded ? ' is-near-an-end' : '') + (value === Math.round(mark.place * max) ? ' is-here' : '')}
                    // Under the place the slider's thumb stands at for it.
                    style={end ? undefined : { left: 'calc(8px + (100% - 16px) * ' + mark.place + ')' }}
                    onClick={() => {
                      cancelReturn();
                      props.onHours(mark.hoursAgo);
                    }}
                  >
                    <span className="tick-long">{mark.label}</span>
                    <span className="tick-short" aria-hidden="true">
                      {mark.short}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
        <div className="time-now">
          <span className="cap">As of</span>
          <output className={'dk-time-label' + (tracking && hoursAgo === 0 ? '' : ' is-past')}>{said}</output>
        </div>
      </div>
    </div>
  );
}
