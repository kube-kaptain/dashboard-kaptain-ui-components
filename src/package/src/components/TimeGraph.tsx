// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The graph over the time bar: the tab's pods and its score across the whole
// of history, on the bar's own scale, so that a place on the graph is over
// the same moment on the slider. Two thin strips, each with its own height
// scale, since pods run to tens and a score to millions. A mark stands at
// each deploy.
//
// What it says in words is how things stood at the moment shown. A click
// anywhere on it moves the time bar there, and one near a step or a deploy
// goes to that exactly.

import { useMemo } from 'react';
import type { MouseEvent } from 'react';
import { formatMoment, formatScore } from '../format';
import { deployInShort, deployMs, deploySaid, heightsOf, indexAt, nearestPlace, scoreLevel, seriesOf, stepPath } from '../timegraph';
import { hoursAtPlace, placeAtHours } from '../timeline';
import type { Mark } from '../timeline';
import type { Timeline } from '../types';

const HOUR_MS = 3600000;

// The drawing is this many units wide and stretched to whatever width there
// is, and as many units high as it is pixels: two strips with a gap between.
const WIDE = 1000;
const STRIP = 25;
const GAP = 4;
const HIGH = STRIP * 2 + GAP;
// Room left above and below a line inside its strip.
const INSET = 3.5;
// How near a click has to be to a step or a deploy to go to it, in pixels.
const REACH = 6;
// How near the moment shown has to be to a deploy for the deploy to be
// said, as a part of the bar's length.
const AT_A_DEPLOY = 0.004;

export interface TimeGraphProps {
  timeline: Timeline;
  // The time bar's marks: its scale.
  marks: Mark[];
  // The moment at the bar's right-hand end, in milliseconds.
  latestMs: number;
  // The moment shown, in hours before that.
  hoursAgo: number;
  // What each environment is called, by its full name.
  environmentNames?: Record<string, string>;
  // The reader picked a moment on the graph.
  onHours: (hours: number) => void;
}

export function TimeGraph(props: TimeGraphProps) {
  const { timeline, marks, latestMs } = props;

  const drawn = useMemo(() => {
    const names = props.environmentNames || {};
    const series = seriesOf(timeline);
    const place = (moment: number) => placeAtHours(marks, (latestMs - moment) / HOUR_MS);
    const places = series.times.map(place);
    const xs = places.map((at) => at * WIDE);
    const total = timeline.environments.length;
    // The stretches with an environment out of date or without data: what
    // is drawn over them is of fewer environments than the rest.
    const quiet: { from: number; to: number }[] = [];
    series.reporting.forEach((reporting, index) => {
      if (reporting >= total) return;
      const to = index + 1 < xs.length ? xs[index + 1] : WIDE;
      if (to > xs[index]) quiet.push({ from: xs[index], to });
    });
    const deploys = timeline.deploys
      .map((deploy) => {
        const moment = deployMs(deploy);
        const name = names[deploy.environment] || deploy.environment;
        const title = deploySaid(deploy, name) + '. ' + (formatMoment(deploy.startedAt || deploy.at) || '');
        return { deploy, moment, place: place(moment), said: deployInShort(deploy, name), title };
      })
      .filter((deploy) => deploy.moment <= latestMs);
    return {
      series,
      places,
      quiet,
      deploys,
      pods: stepPath(xs, heightsOf(series.pods, INSET, STRIP - INSET), WIDE),
      score: stepPath(xs, heightsOf(series.score.map(scoreLevel), STRIP + GAP + INSET, HIGH - INSET), WIDE),
    };
  }, [timeline, marks, latestMs, props.environmentNames]);

  const momentMs = latestMs - props.hoursAgo * HOUR_MS;
  const here = placeAtHours(marks, props.hoursAgo);
  const at = indexAt(drawn.series.times, momentMs);
  const reporting = drawn.series.reporting[at];
  const total = timeline.environments.length;
  const nearDeploy = nearestPlace(
    drawn.deploys.map((deploy) => deploy.place),
    here,
    AT_A_DEPLOY,
  );

  function hoursOf(moment: number): number {
    return Math.max(0, (latestMs - moment) / HOUR_MS);
  }

  function pick(event: MouseEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width <= 0) return;
    const place = (event.clientX - box.left) / box.width;
    const reach = REACH / box.width;
    // The first point is only where the window opens, not a step.
    const step = nearestPlace(drawn.places.slice(1), place, reach);
    const deploy = nearestPlace(
      drawn.deploys.map((candidate) => candidate.place),
      place,
      reach,
    );
    if (deploy !== null) props.onHours(hoursOf(drawn.deploys[deploy].moment));
    else if (step !== null) props.onHours(hoursOf(drawn.series.times[step + 1]));
    else props.onHours(hoursAtPlace(marks, place));
  }

  return (
    <div className="timegraph">
      <div className="tg-said">
        <span className="tg-key tg-pods">
          <i />
          Pods <b>{drawn.series.pods[at]}</b>
        </span>
        <span className="tg-key tg-score" title="The priorities of the tab's rows, summed. Drawn by its order of magnitude.">
          <i />
          Score <b>{formatScore(drawn.series.score[at])}</b>
        </span>
        {reporting < total ? (
          <span className="tg-quiet">
            {reporting} of {total} reporting
          </span>
        ) : null}
        {nearDeploy !== null ? <span className="tg-deploy">{drawn.deploys[nearDeploy].said}</span> : null}
      </div>
      <div className="tg-plot" onClick={pick}>
        <svg
          className="tg-lines"
          viewBox={'0 0 ' + WIDE + ' ' + HIGH}
          preserveAspectRatio="none"
          role="img"
          aria-label="Pods and score over the history the time bar covers"
        >
          <rect className="tg-strip" x={0} y={0} width={WIDE} height={STRIP} />
          <rect className="tg-strip" x={0} y={STRIP + GAP} width={WIDE} height={STRIP} />
          {drawn.quiet.map((span) => (
            <rect key={span.from} className="tg-quiet-span" x={span.from} y={0} width={span.to - span.from} height={HIGH} />
          ))}
          {marks.slice(1, -1).map((mark, index) => {
            const x = (1 - (index + 1) / (marks.length - 1)) * WIDE;
            return <line key={mark.label} className="tg-rule" x1={x} x2={x} y1={0} y2={HIGH} vectorEffect="non-scaling-stroke" />;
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
            onClick={(event) => {
              event.stopPropagation();
              props.onHours(hoursOf(deploy.moment));
            }}
          />
        ))}
        <i className="tg-cursor" style={{ left: here * 100 + '%' }} />
      </div>
    </div>
  );
}
