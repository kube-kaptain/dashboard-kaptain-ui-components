// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// One graph of use over time: what a pod or a workload used of one thing,
// against what it asked for and what it was limited to, across the stretch
// the time bar covers and on the bar's own scale.
//
// The line is the highest reading in each span, so that a spike is never
// hidden by the spans being long, with the average fainter under it where
// the two differ. It breaks where nothing was read. The request and the
// limit are flat lines that step where they change.
//
// A line stands at the moment shown, and the figures said over the graph
// are of that moment. A tap moves the time bar there. A drag sideways marks
// out a stretch for the bar to cover alone.

import { useMemo } from 'react';
import { hoursAtPlace, placeAtHours } from '../timeline';
import type { Scale } from '../timeline';
import type { Use } from '../types';
import { boundAt, boundsOf, levelPath, linePath, mostOf, readingAt, runsOf } from '../usegraph';
import type { Measure } from '../usegraph';
import { useDragSelect } from './useDragSelect';

const HOUR_MS = 3600000;

// The drawing is this many units wide and high, and stretched to whatever
// room there is.
const WIDE = 1000;
const HIGH = 100;
// Room left over the highest thing drawn, and under nothing at all.
const HEADROOM = 1.12;
const FLOOR = 99;

export interface UseGraphProps {
  // What is measured, in words: CPU, Memory.
  name: string;
  measure: Measure;
  use: Use;
  // How an amount of it is written.
  format: (amount: number) => string;
  // What its limit is called: a volume has a size.
  limitName?: string;
  // The time bar's scale, the moment at its right-hand end in milliseconds,
  // and the moment shown, in hours before that.
  scale: Scale;
  latestMs: number;
  hoursAgo: number;
  onHours: (hours: number) => void;
  onWindow?: (fromHours: number, toHours: number) => void;
}

export function UseGraph(props: UseGraphProps) {
  const { use, measure, scale, latestMs, format } = props;
  const limitName = props.limitName || 'limit';

  const drawn = useMemo(() => {
    const spanHours = scale.marks.length > 1 ? scale.marks[scale.marks.length - 1].hoursAgo : 0;
    const startMs = latestMs - spanHours * HOUR_MS;
    const runs = runsOf(use, measure);
    const steps = boundsOf(use, measure);
    const most = mostOf(runs, steps, startMs, latestMs);
    const top = most > 0 ? most * HEADROOM : 1;
    const x = (moment: number) => placeAtHours(scale, (latestMs - moment) / HOUR_MS) * WIDE;
    const y = (amount: number) => FLOOR - (amount / top) * (FLOOR - 1);

    // Only readings inside the stretch are drawn. While a narrower stretch
    // is still being read, what is held is of the wider one before it.
    const inView = runs.map((run) => run.filter((point) => point.ms >= startMs && point.ms <= latestMs)).filter((run) => run.length > 0);
    const differs = inView.some((run) => run.some((point) => point.average !== point.highest));
    let peak: number | null = null;
    inView.forEach((run) => {
      run.forEach((point) => {
        peak = peak === null ? point.highest : Math.max(peak, point.highest);
      });
    });
    const stepXs = steps.map((step) => x(Math.max(startMs, Math.min(latestMs, step.ms))));
    return {
      runs,
      steps,
      peak: peak as number | null,
      highest: inView.map((run) =>
        linePath(
          run.map((point) => x(point.ms)),
          run.map((point) => y(point.highest)),
        ),
      ),
      average: differs
        ? inView.map((run) =>
            linePath(
              run.map((point) => x(point.ms)),
              run.map((point) => y(point.average)),
            ),
          )
        : [],
      request: levelPath(
        stepXs,
        steps.map((step) => (step.request === null ? null : y(step.request))),
        WIDE,
      ),
      limit: levelPath(
        stepXs,
        steps.map((step) => (step.limit === null ? null : y(step.limit))),
        WIDE,
      ),
    };
  }, [use, measure, scale, latestMs]);

  const momentMs = latestMs - props.hoursAgo * HOUR_MS;
  const here = placeAtHours(scale, props.hoursAgo);
  const reading = readingAt(drawn.runs, momentMs, use.periodSeconds);
  const bound = boundAt(drawn.steps, momentMs);

  const onWindow = props.onWindow;
  const drag = useDragSelect(
    (place) => props.onHours(hoursAtPlace(scale, place)),
    onWindow ? (from, to) => onWindow(hoursAtPlace(scale, from), hoursAtPlace(scale, to)) : undefined,
  );

  return (
    <div className="ug">
      <div className="ug-said">
        <b className="ug-name">{props.name}</b>
        {reading ? <b className="ug-now">{format(reading.highest)}</b> : <span className="ug-none">no reading</span>}
        {reading && reading.average !== reading.highest ? <span className="ug-less">average {format(reading.average)}</span> : null}
        {drawn.peak !== null ? <span className="ug-less">most in view {format(drawn.peak)}</span> : null}
        {measure === 'volume' ? null : (
          <span className="ug-key ug-request">
            <i />
            request {bound && bound.request !== null ? format(bound.request) : 'none'}
          </span>
        )}
        <span className="ug-key ug-limit">
          <i />
          {limitName} {bound && bound.limit !== null ? format(bound.limit) : 'none'}
        </span>
      </div>
      <div className={'ug-plot' + (onWindow ? ' can-mark' : '')} {...drag.handlers}>
        <svg className="ug-lines" viewBox={'0 0 ' + WIDE + ' ' + HIGH} preserveAspectRatio="none" role="img" aria-label={props.name + ' use over the stretch the time bar covers'}>
          {scale.marks.slice(1, -1).map((mark) => {
            const x = mark.place * WIDE;
            return <line key={mark.hoursAgo} className="ug-rule" x1={x} x2={x} y1={0} y2={HIGH} vectorEffect="non-scaling-stroke" />;
          })}
          <line className="ug-floor" x1={0} x2={WIDE} y1={FLOOR} y2={FLOOR} vectorEffect="non-scaling-stroke" />
          {drawn.limit ? <path className="ug-line ug-line-limit" d={drawn.limit} vectorEffect="non-scaling-stroke" /> : null}
          {drawn.request ? <path className="ug-line ug-line-request" d={drawn.request} vectorEffect="non-scaling-stroke" /> : null}
          {drawn.average.map((path, index) => (
            <path key={'average' + index} className="ug-line ug-line-average" d={path} vectorEffect="non-scaling-stroke" />
          ))}
          {drawn.highest.map((path, index) => (
            <path key={'highest' + index} className="ug-line ug-line-use" d={path} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        {drag.marking ? (
          <i className="tg-marking" style={{ left: drag.marking.from * 100 + '%', width: (drag.marking.to - drag.marking.from) * 100 + '%' }} />
        ) : null}
        <i className="tg-cursor" style={{ left: here * 100 + '%' }} />
      </div>
    </div>
  );
}
