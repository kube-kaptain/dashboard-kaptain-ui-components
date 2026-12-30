// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The time bar: a slider over the history the api holds, from its earliest
// moment on the left to now on the right.
//
// Tracking on: the view is at now and follows it. Tracking off: the view
// holds one moment. Moving the bar turns tracking off, and the view stays
// where it was put. The button turns it off too, which holds the moment
// shown, and turns it back on, which glides the bar back to now.

import { useEffect, useMemo, useRef } from 'react';
import { timeSaid } from '../format';
import { STEP, hoursAtValue, marksFor, sliderMax, valueAtHours } from '../timeline';
import type { Timeline } from '../types';
import { TimeGraph } from './TimeGraph';

// How long the glide back to now takes, in milliseconds: a second for each
// week it has to come back over, and never less than a second.
const GLIDE_MS_A_WEEK = 1000;
const GLIDE_LEAST_MS = 1000;
const HOURS_A_WEEK = 168;

export interface TimeBarProps {
  // How far back history goes, in hours.
  spanHours: number;
  // The moment shown, in hours before now. Zero is now.
  hoursAgo: number;
  // The reader put the bar at a moment: it is to be held there.
  onHours: (hours: number) => void;
  // The bar is on its way back to now, and has got this far.
  onGlide: (hours: number) => void;
  tracking: boolean;
  onTracking: (tracking: boolean) => void;
  // The tab's pods, score and deploys over history, drawn as a graph over
  // the slider. Left out or null, there is no graph. It needs the moment at
  // the bar's right-hand end, in milliseconds, to place anything.
  timeline?: Timeline | null;
  latestMs?: number;
  // What each environment is called, by its full name, for a deploy's words.
  environmentNames?: Record<string, string>;
}

export function TimeBar(props: TimeBarProps) {
  const { hoursAgo, tracking } = props;
  // The scale only changes when history grows past another mark, not with
  // every minute that goes by.
  const quarterHours = Math.round(props.spanHours * 4);
  const marks = useMemo(() => marksFor(quarterHours / 4), [quarterHours]);
  const max = sliderMax(marks);
  const value = valueAtHours(marks, hoursAgo);

  const frame = useRef<number | null>(null);
  // What the glide back needs, as of the latest draw.
  const latest = useRef({ marks, value, onGlide: props.onGlide });
  latest.current = { marks, value, onGlide: props.onGlide };

  function cancelReturn() {
    if (frame.current !== null) {
      window.cancelAnimationFrame(frame.current);
      frame.current = null;
    }
  }

  // Glide from where the bar is to now. Arriving is what makes the view
  // follow now again, so a bar already there is told it has arrived.
  function returnToNow() {
    cancelReturn();
    const top = sliderMax(latest.current.marks);
    const from = latest.current.value;
    const distance = top - from;
    if (distance <= 0) {
      latest.current.onGlide(0);
      return;
    }
    const weeks = hoursAtValue(latest.current.marks, from) / HOURS_A_WEEK;
    const duration = Math.max(GLIDE_LEAST_MS, weeks * GLIDE_MS_A_WEEK);
    let started: number | null = null;
    const step = (time: number) => {
      if (started === null) started = time;
      const progress = Math.min(1, (time - started) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const at = progress >= 1 ? top : Math.round(from + distance * eased);
      latest.current.onGlide(hoursAtValue(latest.current.marks, at));
      frame.current = progress < 1 ? window.requestAnimationFrame(step) : null;
    };
    frame.current = window.requestAnimationFrame(step);
  }

  useEffect(() => cancelReturn, []);

  const disabled = marks.length < 2;
  const ticks = marks.slice().reverse();
  // A held moment is not now, however lately it was held.
  const said = tracking || hoursAgo >= 1 / 60 ? timeSaid(hoursAgo) : 'a moment ago';
  const graphed = !disabled && props.timeline && props.latestMs !== undefined ? props.timeline : null;

  return (
    <div className={'timebar' + (graphed ? ' has-graph' : '')}>
      <div className="timebar-in">
        <button
          type="button"
          className={'track-btn' + (tracking ? ' is-on' : '')}
          aria-pressed={tracking}
          title="On: the view follows now. Off: it holds the moment shown. Moving the bar turns it off."
          onClick={() => {
            if (tracking) {
              cancelReturn();
              props.onTracking(false);
            } else {
              props.onTracking(true);
              returnToNow();
            }
          }}
        >
          Tracking <b>{tracking ? 'on' : 'off'}</b>
        </button>
        <div className="time-rail">
          {graphed ? (
            <TimeGraph
              timeline={graphed}
              marks={marks}
              latestMs={props.latestMs as number}
              hoursAgo={hoursAgo}
              environmentNames={props.environmentNames}
              onHours={(hours) => {
                cancelReturn();
                props.onHours(hours);
              }}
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
              props.onHours(hoursAtValue(marks, Number(event.target.value)));
            }}
          />
          <div className="time-ticks">
            {disabled ? (
              <span className="time-tick">no history yet</span>
            ) : (
              ticks.map((mark, index) => (
                <button
                  key={mark.label}
                  type="button"
                  className={'time-tick' + (value === index * STEP ? ' is-here' : '')}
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
              ))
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
