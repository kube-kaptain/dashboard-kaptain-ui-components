// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The graph over the time bar: the tab's pods and its score across the
// stretch the bar covers, on the bar's own scale, so that a place on the
// graph is over the same moment on the slider. Two thin strips, each with
// its own height scale, since pods run to tens and a score to millions. A
// mark stands at each deploy.
//
// What it says in words is how things stood at the moment shown. A tap
// anywhere on it moves the time bar there, and one near a step or a deploy
// goes to that exactly. A drag sideways marks out a stretch of it, for the
// bar to cover that stretch alone.

import { useMemo } from 'react';
import { formatMoment, formatScore } from '../format';
import type { Zone } from '../format';
import { deployInShort, deployMs, deploySaid, heightsOf, indexAt, nearestPlace, scoreLevel, seriesOf, stepPath } from '../timegraph';
import { hoursAtPlace, placeAtHours } from '../timeline';
import type { Scale } from '../timeline';
import type { Timeline } from '../types';
import { useDragSelect } from './useDragSelect';

const HOUR_MS = 3600000;

// The drawing is this many units wide and stretched to whatever width there
// is, and as many units high as it is pixels: two strips with a gap between.
const WIDE = 1000;
const STRIP = 25;
const GAP = 4;
const HIGH = STRIP * 2 + GAP;
// Room left above and below a line inside its strip.
const INSET = 3.5;
// How near a tap has to be to a step or a deploy to go to it, in pixels.
const REACH = 6;
// How near the moment shown has to be to a deploy for the deploy to be
// said, as a part of the bar's length.
const AT_A_DEPLOY = 0.004;

export interface TimeGraphProps {
  timeline: Timeline;
  // The time bar's scale.
  scale: Scale;
  // The moment at the bar's right-hand end, in milliseconds.
  latestMs: number;
  // The moment shown, in hours before that.
  hoursAgo: number;
  // What each environment is called, by its full name.
  environmentNames?: Record<string, string>;
  // The zone a deploy's time is written in. Left out, it is the page's.
  zone?: Zone;
  // The reader picked a moment on the graph.
  onHours: (hours: number) => void;
  // The reader marked out a stretch of the graph: its two ends, in hours
  // before the bar's right-hand end, the further back first. Left out, a
  // drag marks nothing.
  onWindow?: (fromHours: number, toHours: number) => void;
}

export function TimeGraph(props: TimeGraphProps) {
  const { timeline, scale, latestMs } = props;

  const drawn = useMemo(() => {
    const names = props.environmentNames || {};
    const whole = seriesOf(timeline);
    // Only what falls in the stretch the bar covers is drawn: from the point
    // that held when it begins, to the last at or before its end. The lines
    // are then as tall as what is in view allows, not what is out of it.
    const spanHours = scale.marks.length > 1 ? scale.marks[scale.marks.length - 1].hoursAgo : 0;
    const startMs = latestMs - spanHours * HOUR_MS;
    const first = indexAt(whole.times, startMs);
    const last = Math.max(first, indexAt(whole.times, latestMs));
    const cut = (values: number[]) => values.slice(first, last + 1);
    const times = cut(whole.times);
    const pods = cut(whole.pods);
    const score = cut(whole.score);
    const reporting = cut(whole.reporting);

    const place = (moment: number) => placeAtHours(scale, (latestMs - moment) / HOUR_MS);
    const places = times.map(place);
    const xs = places.map((at) => at * WIDE);
    const total = timeline.environments.length;
    // The stretches with an environment out of date or without data: what
    // is drawn over them is of fewer environments than the rest.
    const quiet: { from: number; to: number }[] = [];
    reporting.forEach((count, index) => {
      if (count >= total) return;
      const to = index + 1 < xs.length ? xs[index + 1] : WIDE;
      if (to > xs[index]) quiet.push({ from: xs[index], to });
    });
    const deploys = timeline.deploys
      .map((deploy) => {
        const moment = deployMs(deploy);
        const name = names[deploy.environment] || deploy.environment;
        const title = deploySaid(deploy, name) + '. ' + (formatMoment(deploy.startedAt || deploy.at, false, props.zone) || '');
        return { deploy, moment, place: place(moment), said: deployInShort(deploy, name), title };
      })
      .filter((deploy) => deploy.moment >= startMs && deploy.moment <= latestMs);
    return {
      whole,
      times,
      places,
      quiet,
      deploys,
      pods: stepPath(xs, heightsOf(pods, INSET, STRIP - INSET), WIDE),
      score: stepPath(xs, heightsOf(score.map(scoreLevel), STRIP + GAP + INSET, HIGH - INSET), WIDE),
    };
  }, [timeline, scale, latestMs, props.environmentNames, props.zone]);

  const momentMs = latestMs - props.hoursAgo * HOUR_MS;
  const here = placeAtHours(scale, props.hoursAgo);
  const at = indexAt(drawn.whole.times, momentMs);
  const reporting = drawn.whole.reporting[at];
  const total = timeline.environments.length;
  const nearDeploy = nearestPlace(
    drawn.deploys.map((deploy) => deploy.place),
    here,
    AT_A_DEPLOY,
  );

  function hoursOf(moment: number): number {
    return Math.max(0, (latestMs - moment) / HOUR_MS);
  }

  // A tap at a place on the graph, which is so many pixels wide.
  function pick(place: number, width: number) {
    const reach = REACH / width;
    // The first point is only where the stretch opens, not a step.
    const step = nearestPlace(drawn.places.slice(1), place, reach);
    const deploy = nearestPlace(
      drawn.deploys.map((candidate) => candidate.place),
      place,
      reach,
    );
    if (deploy !== null) props.onHours(hoursOf(drawn.deploys[deploy].moment));
    else if (step !== null) props.onHours(hoursOf(drawn.times[step + 1]));
    else props.onHours(hoursAtPlace(scale, place));
  }

  const onWindow = props.onWindow;
  const drag = useDragSelect(pick, onWindow ? (from, to) => onWindow(hoursAtPlace(scale, from), hoursAtPlace(scale, to)) : undefined);

  return (
    <div className="timegraph">
      <div className="tg-said">
        {/* The words give way on a narrow bar over a window, where the line
            has the way back to make room for as well: the colours say which
            is which. */}
        <span className="tg-key tg-pods" title="Pods">
          <i />
          <span className="tg-word">Pods</span>
          <b>{drawn.whole.pods[at]}</b>
        </span>
        <span className="tg-key tg-score" title="Score: the priorities of the tab's rows, summed. Drawn by its order of magnitude.">
          <i />
          <span className="tg-word">Score</span>
          <b>{formatScore(drawn.whole.score[at])}</b>
        </span>
        {reporting < total ? (
          <span className="tg-quiet">
            {reporting} of {total} reporting
          </span>
        ) : null}
        {nearDeploy !== null ? <span className="tg-deploy">{drawn.deploys[nearDeploy].said}</span> : null}
      </div>
      <div className={'tg-plot' + (onWindow ? ' can-mark' : '')} {...drag.handlers}>
        <svg
          className="tg-lines"
          viewBox={'0 0 ' + WIDE + ' ' + HIGH}
          preserveAspectRatio="none"
          role="img"
          aria-label="Pods and score over the stretch the time bar covers"
        >
          <rect className="tg-strip" x={0} y={0} width={WIDE} height={STRIP} />
          <rect className="tg-strip" x={0} y={STRIP + GAP} width={WIDE} height={STRIP} />
          {drawn.quiet.map((span) => (
            <rect key={span.from} className="tg-quiet-span" x={span.from} y={0} width={span.to - span.from} height={HIGH} />
          ))}
          {scale.marks.slice(1, -1).map((mark) => {
            const x = mark.place * WIDE;
            return <line key={mark.hoursAgo} className="tg-rule" x1={x} x2={x} y1={0} y2={HIGH} vectorEffect="non-scaling-stroke" />;
          })}
          <path className="tg-line tg-line-pods" d={drawn.pods} vectorEffect="non-scaling-stroke" />
          <path className="tg-line tg-line-score" d={drawn.score} vectorEffect="non-scaling-stroke" />
        </svg>
        {drawn.deploys.map((deploy) => (
          <button
            key={deploy.deploy.environment + deploy.moment}
            type="button"
            className={'tg-mark' + (deploy.deploy.state === 'failed' || deploy.deploy.state === 'interrupted' ? ' is-failed' : '')}
            style={{ left: deploy.place * 100 + '%' }}
            title={deploy.title}
            aria-label={deploy.title}
            // For a key press. A pointer's tap is the graph's, which goes
            // to the deploy it lands on.
            onClick={() => props.onHours(hoursOf(deploy.moment))}
          />
        ))}
        {drag.marking ? (
          <i className="tg-marking" style={{ left: drag.marking.from * 100 + '%', width: (drag.marking.to - drag.marking.from) * 100 + '%' }} />
        ) : null}
        <i className="tg-cursor" style={{ left: here * 100 + '%' }} />
      </div>
    </div>
  );
}
