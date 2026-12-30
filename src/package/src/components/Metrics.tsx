// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The graphs of what one pod or one workload used over time: CPU, memory
// and storage, one above the other on the time bar's own scale, in place of
// the page above the bar. The bar stays where it is, and moves all three.
//
// The three share all the height there is. On a wide screen the detail of
// what was picked is under them, a scroll down, as it was under the grid.

import type { ReactNode } from 'react';
import { formatCpu, formatSize } from '../format';
import type { Scale } from '../timeline';
import { hasAny } from '../usegraph';
import type { UseSubject } from '../usegraph';
import type { UseRead } from '../useUse';
import { UseGraph } from './UseGraph';

export interface MetricsProps {
  subject: UseSubject;
  // What the environment is called.
  environmentLabel: string;
  read: UseRead;
  // The time bar's scale, the moment at its right-hand end in milliseconds,
  // and the moment shown, in hours before that.
  scale: Scale;
  latestMs: number;
  hoursAgo: number;
  onHours: (hours: number) => void;
  onWindow?: (fromHours: number, toHours: number) => void;
  // The time bar covers a window the reader chose, and the way back to the
  // whole of history.
  windowed?: boolean;
  onWhole?: () => void;
  onClose: () => void;
  // The detail of what was picked, shown under the graphs on a wide screen.
  children?: ReactNode;
}

function cpuSaid(amount: number): string {
  return amount === 0 ? '0m' : formatCpu(amount);
}

function sizeSaid(amount: number): string {
  return amount === 0 ? '0' : formatSize(amount);
}

export function Metrics(props: MetricsProps) {
  const { subject, read } = props;
  const use = read.use;
  const along = { scale: props.scale, latestMs: props.latestMs, hoursAgo: props.hoursAgo, onHours: props.onHours, onWindow: props.onWindow };

  let body: ReactNode;
  if (use) {
    // A pod or a workload with volume claims has two kinds of storage, on
    // scales too far apart to share: megabytes of its own, which Kubernetes
    // calls ephemeral, and gigabytes of volume. They share storage's third.
    const volumes = hasAny(use, 'volume');
    body = (
      <div className="metrics-graphs">
        <UseGraph name="CPU" measure="cpu" use={use} format={cpuSaid} {...along} />
        <UseGraph name="Memory" measure="memory" use={use} format={sizeSaid} {...along} />
        <div className={'metrics-disk' + (volumes ? ' has-volumes' : '')}>
          <UseGraph name="Storage" measure="disk" use={use} format={sizeSaid} {...along} />
          {volumes ? <UseGraph name="Volumes" measure="volume" use={use} format={sizeSaid} limitName="size" {...along} /> : null}
        </div>
      </div>
    );
  } else if (read.state === 'none') {
    body = <p className="metrics-none">This dashboard's api has no use over time to give.</p>;
  } else if (read.state === 'failed') {
    body = <p className="metrics-none">What was used could not be read.</p>;
  } else {
    body = <p className="metrics-none">Reading...</p>;
  }

  const separator = (
    <span className="sep" aria-hidden="true">
      /
    </span>
  );

  return (
    <section className="metrics" aria-label="Use over time">
      <header className="metrics-head">
        <div className="crumbs">
          <span className="crumb-env" title={subject.environment}>
            {props.environmentLabel}
          </span>
          {separator}
          <span className="crumb is-here">{subject.name}</span>
          {subject.pod ? separator : null}
          {subject.pod ? <span className="crumb is-here">{subject.pod}</span> : null}
          <span className="metrics-kind">{subject.pod ? 'Pod' : subject.kind}</span>
          {use && read.state === 'failed' ? <span className="metrics-stale">could not be read again: this is what was last read</span> : null}
        </div>
        <div className="metrics-tools">
          {/* The same as the one on the time bar, here where the eye is. */}
          {props.windowed && props.onWhole ? (
            <button type="button" className="zoom-out" title="Back to the whole of history" onClick={props.onWhole}>
              Zoom out
            </button>
          ) : null}
          <button type="button" className="x" aria-label="Close metrics" onClick={props.onClose}>
            ✕
          </button>
        </div>
      </header>
      {/* The graphs have all the height there is, a third each. The detail
          is under them, a scroll away. */}
      <div className="metrics-scroll">
        {body}
        {props.children ? <div className="metrics-detail">{props.children}</div> : null}
      </div>
    </section>
  );
}
