// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The time bar: a slider over the history the api holds, from its earliest
// moment on the left to now on the right.
//
// Tracking on: the view belongs at now. Drag into the past and it holds for a
// second after letting go, then glides back. Tracking off: it stays where it
// is put.

import { useEffect, useMemo, useRef } from 'react';
import { timeSaid } from '../format';
import { STEP, hoursAtValue, marksFor, sliderMax, valueAtHours } from '../timeline';

const HOLD_MS = 1000;

export interface TimeBarProps {
  // How far back history goes, in hours.
  spanHours: number;
  // The moment shown, in hours before now. Zero is now.
  hoursAgo: number;
  onHours: (hours: number) => void;
  tracking: boolean;
  onTracking: (tracking: boolean) => void;
}

export function TimeBar(props: TimeBarProps) {
  const { hoursAgo, tracking } = props;
  // The scale only changes when history grows past another mark, not with
  // every minute that goes by.
  const quarterHours = Math.round(props.spanHours * 4);
  const marks = useMemo(() => marksFor(quarterHours / 4), [quarterHours]);
  const max = sliderMax(marks);
  const value = valueAtHours(marks, hoursAgo);

  const timer = useRef<number | null>(null);
  const frame = useRef<number | null>(null);
  // What the glide back needs, as of the latest draw.
  const latest = useRef({ marks, value, tracking, onHours: props.onHours });
  latest.current = { marks, value, tracking, onHours: props.onHours };

  function cancelReturn() {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    if (frame.current !== null) {
      window.cancelAnimationFrame(frame.current);
      frame.current = null;
    }
  }

  function returnToNow(delay: number) {
    cancelReturn();
    timer.current = window.setTimeout(() => {
      timer.current = null;
      const now = latest.current;
      const top = sliderMax(now.marks);
      const from = now.value;
      const distance = top - from;
      if (!now.tracking || distance <= 0) return;
      const duration = 350 + distance * 0.9;
      let started: number | null = null;
      const step = (time: number) => {
        if (started === null) started = time;
        const progress = Math.min(1, (time - started) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        const at = progress >= 1 ? top : Math.round(from + distance * eased);
        latest.current.onHours(hoursAtValue(latest.current.marks, at));
        frame.current = progress < 1 ? window.requestAnimationFrame(step) : null;
      };
      frame.current = window.requestAnimationFrame(step);
    }, delay);
  }

  useEffect(() => cancelReturn, []);

  const disabled = marks.length < 2;
  const ticks = marks.slice().reverse();

  return (
    <div className="timebar">
      <button
        type="button"
        className={'track-btn' + (tracking ? ' is-on' : '')}
        aria-pressed={tracking}
        title="On: the view returns to now a second after you let go. Off: it stays where you put it."
        onClick={() => {
          props.onTracking(!tracking);
          latest.current.tracking = !tracking;
          if (!tracking) returnToNow(0);
          else cancelReturn();
        }}
      >
        Tracking <b>{tracking ? 'on' : 'off'}</b>
      </button>
      <div className="time-rail">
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
          onPointerUp={() => {
            if (latest.current.tracking) returnToNow(HOLD_MS);
          }}
          onKeyUp={() => {
            if (latest.current.tracking) returnToNow(HOLD_MS);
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
                  if (latest.current.tracking) returnToNow(HOLD_MS);
                }}
              >
                {mark.label}
              </button>
            ))
          )}
        </div>
      </div>
      <div className="time-now">
        <span className="cap">As of</span>
        <output className={'dk-time-label' + (hoursAgo === 0 ? '' : ' is-past')}>{timeSaid(hoursAgo)}</output>
      </div>
    </div>
  );
}
