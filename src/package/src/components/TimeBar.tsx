// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The time bar: a slider over the history the api holds, from its earliest
// moment on the left to now on the right. Or over a window of it the reader
// has chosen, by marking out a stretch of the graph or by naming its two
// ends: then it runs from that stretch's start to its end, with an arrow at
// each end to move the window along, until the reader zooms out again.
//
// Tracking: the view is at now and follows it. Static: the view holds one
// moment. Moving the bar makes it static, and the view stays where it was
// put. The button does too, which holds the moment shown, and makes it
// tracking again, which glides the bar back to now. The two arrows beside
// it step the moment shown from one change to the next.
//
// The bar's scale is linear unless the reader chooses logarithmic. The
// slider, its marks and the graph over it are all on the one scale.
//
// Where there is room, the scale, the window's two ends and the zone times
// are written in are all on the bar. Where there is not, they are behind
// its menu button.

import { useEffect, useRef, useState } from 'react';
import { fromInputValue, timeSaid, toInputValue, zoneSaid } from '../format';
import type { Zone } from '../format';
import { hoursAtValue, valueAtHours } from '../timeline';
import type { ScaleKind } from '../timeline';
import type { Timeline } from '../types';
import { useBarScale } from '../useBarScale';
import { Segmented } from './Chrome';
import type { Option } from './Chrome';
import { TimeGraph } from './TimeGraph';

const HOUR_MS = 3600000;
const MINUTE_MS = 60000;

// How long the glide back to now takes, in milliseconds: a second for each
// week it has to come back over, and never less than a second.
const GLIDE_MS_A_WEEK = 1000;
const GLIDE_LEAST_MS = 1000;
const HOURS_A_WEEK = 168;

const SCALES: Option[] = [
  { id: 'linear', label: 'Linear' },
  { id: 'log', label: 'Logarithmic' },
];
const SCALES_SAID =
  'Linear: every hour is the same width. Logarithmic: recent time is stretched, so the last hour gets as much room as weeks further back.';

const ZONES: Option[] = [
  { id: 'utc', label: 'UTC' },
  { id: 'local', label: 'Local' },
];

// A mark of the linear scale this near an end of the bar has no room beside
// that end's own on a narrow bar, and is not shown there. An end that says
// when it is, as a window's does, takes more room than "start" or "now".
const NEAR_THE_START = 0.17;
const NEAR_NOW = 0.87;
const NEAR_A_DATED_END = 0.25;

// Which way along the bar: back into the past, or on towards now.
export type Direction = -1 | 1;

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
  // The reader asked for the change before the moment shown, or the one
  // after it. Left out, no stepping is offered. canStep says which ways
  // there is a change to step to.
  onStep?: (direction: Direction) => void;
  canStep?: { earlier: boolean; later: boolean };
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
  // The reader named the window's two ends, in milliseconds. Left out, the
  // ends cannot be named.
  onStretch?: (fromMs: number, toMs: number) => void;
  // The reader asked for the window to be moved along. canShift says which
  // ways it can be.
  onShift?: (direction: Direction) => void;
  canShift?: { earlier: boolean; later: boolean };
  // The reader asked for the whole of history again.
  onWhole?: () => void;
  // The zone times are written in, and the reader's choice of another.
  // Left out, it is UTC, and no choice is offered here.
  zone?: Zone;
  onZone?: (zone: Zone) => void;
  // What each environment is called, by its full name, for a deploy's words.
  environmentNames?: Record<string, string>;
}

// The window's two ends, each to be named by its date and time.
function Ends(props: { startMs: number; endMs: number; nowMs: number; zone: Zone; onStretch: (fromMs: number, toMs: number) => void }) {
  const { startMs, endMs, nowMs, zone } = props;
  return (
    <>
      <label className="time-end">
        <span className="cap">From</span>
        <input
          type="datetime-local"
          value={toInputValue(startMs, zone)}
          max={toInputValue(endMs - MINUTE_MS, zone)}
          onChange={(event) => {
            const from = fromInputValue(event.target.value, zone);
            if (from !== null && from < endMs) props.onStretch(from, endMs);
          }}
        />
      </label>
      <label className="time-end">
        <span className="cap">To</span>
        <input
          type="datetime-local"
          value={toInputValue(endMs, zone)}
          min={toInputValue(startMs + MINUTE_MS, zone)}
          max={toInputValue(nowMs, zone)}
          onChange={(event) => {
            const to = fromInputValue(event.target.value, zone);
            if (to !== null && to > startMs) props.onStretch(startMs, Math.min(to, nowMs));
          }}
        />
      </label>
    </>
  );
}

export function TimeBar(props: TimeBarProps) {
  const { hoursAgo, tracking } = props;
  const kind: ScaleKind = props.scale || 'linear';
  const zone: Zone = props.zone || 'utc';
  const windowed = !!props.windowed;
  const endMs = props.latestMs === undefined ? Date.now() : props.latestMs;
  const { scale, endsNow } = useBarScale(kind, props.spanHours, endMs, props.nowMs, windowed, zone);
  const max = scale.max;
  const value = valueAtHours(scale, hoursAgo);
  const [menuOpen, setMenuOpen] = useState(false);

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
  const nowMs = props.nowMs === undefined ? endMs : props.nowMs;
  const agoHours = hoursAgo + (endsNow ? 0 : (nowMs - endMs) / HOUR_MS);
  const said = tracking || agoHours >= 1 / 60 ? timeSaid(agoHours) : 'a moment ago';
  const graphed = !disabled && props.timeline && props.latestMs !== undefined ? props.timeline : null;

  const onStretch = props.onStretch;
  const onStep = props.onStep;
  const onShift = props.onShift;
  const onZone = props.onZone;
  const canStep = props.canStep || { earlier: true, later: true };
  const canShift = props.canShift || { earlier: true, later: true };
  // The window's ends can be named once there is a stretch to name them of.
  const ends =
    onStretch && !disabled ? <Ends startMs={endMs - props.spanHours * HOUR_MS} endMs={endMs} nowMs={nowMs} zone={zone} onStretch={onStretch} /> : null;
  const hasMenu = !!(props.onScale || ends || onZone);
  const shifts = windowed && !!onShift;

  return (
    <div className={'timebar' + (graphed ? ' has-graph' : '') + (windowed ? ' is-windowed' : '') + (shifts ? ' has-shifts' : '')}>
      {menuOpen && hasMenu ? (
        <>
          {/* A tap anywhere over the bar closes it. */}
          <div className="time-menu-back" onClick={() => setMenuOpen(false)} />
          <div className="time-menu" role="group" aria-label="Time bar settings">
            <button type="button" className="x time-menu-x" aria-label="Close" onClick={() => setMenuOpen(false)}>
              ✕
            </button>
            {props.onScale ? (
              <div className="time-menu-row" title={SCALES_SAID}>
                <span className="cap">Scale</span>
                <Segmented options={SCALES} current={kind} onPick={(id) => pickScale(id as ScaleKind)} />
              </div>
            ) : null}
            {ends ? <div className="time-menu-row time-menu-ends">{ends}</div> : null}
            {onZone ? (
              <div className="time-menu-row">
                <span className="cap">Times in</span>
                <Segmented options={ZONES} current={zone} onPick={(id) => onZone(id as Zone)} />
                <span className="time-menu-note">{zone === 'local' ? zoneSaid(endMs, zone) : ''}</span>
              </div>
            ) : null}
            {windowed && props.onWhole ? (
              <div className="time-menu-row">
                <button type="button" className="zoom-out" onClick={props.onWhole}>
                  Zoom out
                </button>
              </div>
            ) : null}
          </div>
        </>
      ) : null}
      <div className="timebar-in">
        <div className="time-left">
          {ends ? <div className="time-ends">{ends}</div> : null}
          <div className="time-buttons">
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
                  // A bar that ends at now glides back to it. One that ends
                  // in the past is moved to end at now, and there is nothing
                  // to glide along.
                  if (endsNow) returnToNow();
                }
              }}
            >
              {tracking ? 'Tracking' : 'Static'}
            </button>
            {onStep ? (
              <span className="step-pick">
                <button
                  type="button"
                  aria-label="Previous change"
                  title="Previous change"
                  disabled={!canStep.earlier}
                  onClick={() => {
                    cancelReturn();
                    onStep(-1);
                  }}
                >
                  ‹
                </button>
                <button
                  type="button"
                  aria-label="Next change"
                  title="Next change"
                  disabled={!canStep.later}
                  onClick={() => {
                    cancelReturn();
                    onStep(1);
                  }}
                >
                  ›
                </button>
              </span>
            ) : null}
            {props.onScale ? (
              <button
                type="button"
                className="scale-flip"
                title={SCALES_SAID}
                aria-label={(kind === 'log' ? 'Logarithmic' : 'Linear') + ' scale. Change to ' + (kind === 'log' ? 'linear' : 'logarithmic') + '.'}
                onClick={() => pickScale(kind === 'log' ? 'linear' : 'log')}
              >
                {kind === 'log' ? 'Logarithmic' : 'Linear'}
              </button>
            ) : null}
            {hasMenu ? (
              <button
                type="button"
                className={'menu-btn' + (menuOpen ? ' is-on' : '')}
                aria-label="Time bar settings"
                aria-expanded={menuOpen}
                title="Scale, the window's ends, and the zone times are in"
                onClick={() => setMenuOpen(!menuOpen)}
              >
                ⋯
              </button>
            ) : null}
          </div>
        </div>
        <div className="time-rail">
          {shifts ? (
            <button
              type="button"
              className="shift-btn is-earlier"
              aria-label="Move the window earlier"
              title="Move the window earlier"
              disabled={!canShift.earlier}
              onClick={() => {
                cancelReturn();
                (onShift as (direction: Direction) => void)(-1);
              }}
            >
              ‹
            </button>
          ) : null}
          {shifts ? (
            <button
              type="button"
              className="shift-btn is-later"
              aria-label="Move the window later"
              title="Move the window later"
              disabled={!canShift.later}
              onClick={() => {
                cancelReturn();
                (onShift as (direction: Direction) => void)(1);
              }}
            >
              ›
            </button>
          ) : null}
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
              zone={zone}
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
                // The logarithmic scale's marks over the whole of history are
                // few and short enough to all be shown.
                const crowded =
                  !end &&
                  (scale.kind === 'linear' || windowed) &&
                  (mark.place < (windowed ? NEAR_A_DATED_END : NEAR_THE_START) || mark.place > (endsNow ? NEAR_NOW : 1 - NEAR_A_DATED_END));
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
          {onZone ? (
            <span className="zone-pick" title="The zone every time on the page is written in">
              <Segmented options={ZONES} current={zone} onPick={(id) => onZone(id as Zone)} />
            </span>
          ) : null}
          <div className="time-as-of">
            <span className="cap">As of</span>
            <output className={'dk-time-label' + (tracking && hoursAgo === 0 ? '' : ' is-past')}>{said}</output>
          </div>
        </div>
      </div>
    </div>
  );
}
