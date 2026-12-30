// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The detail under the grid: what one cell, or one pod, has to say.

import type { ReactNode } from 'react';
import { formatCpu, formatHours, formatMoments, formatSize, hoursBetween } from '../format';
import { jobOutcome, podPhase, podSaid, podStatusClass, rankPods, restartSaid, runtimeStatus, unanswered } from '../rows';
import { aggregate, columnIndex, findGroup, findWorkloadRow, severity, statusLabel } from '../table';
import type { Column, DataCell, Measure, Row, Summary, Table } from '../table';
import type { Pod } from '../types';
import type { Selection } from '../view';

export interface DetailProps {
  table: Table;
  selection: Selection;
  onSelect: (selection: Selection | null) => void;
  // The reader asked for the graphs of what this used over time. Given only
  // where there are such graphs to show: for a workload or a pod.
  onMetrics?: () => void;
}

function count(amount: number, one: string, many: string): string {
  return amount + ' ' + (amount === 1 ? one : many);
}

// What the cell's status means here, in a sentence or two.
function sentence(table: Table, cell: DataCell, column: Column, row: Row): string {
  const lines: string[] = [];
  const status = runtimeStatus(cell);
  const replicas = cell.replicas || { desired: 0, ready: 0 };
  const silent = unanswered(cell);
  if (status === 'orphan' && row.level === 'product') {
    lines.push(cell.total + (cell.total === 1 ? ' thing was' : ' things were') + ' found in ' + column.label + ' that it does not declare.');
  } else if (status === 'orphan') {
    lines.push(
      (row.kind === 'Pod' ? 'A pod with no owner, found in ' : 'Found in ') +
        column.label +
        ' and declared nowhere in it. Anything could have made it, so it has no version to show or compare.',
    );
  } else if (row.level === 'product') {
    lines.push(cell.healthy + ' of ' + count(cell.total, 'workload is', 'workloads are') + ' healthy. The row shows the worst status inside it.');
  } else if (status === 'missing') {
    lines.push('Declared in ' + column.label + ', but not found in the namespace.');
  } else if (cell.runs && row.kind === 'Job') {
    const outcome = jobOutcome(cell);
    if (outcome === 'completed') lines.push('Ran once and completed.');
    else if (outcome === 'failed') lines.push('Failed for good, after ' + count(cell.runs.failed, 'attempt', 'attempts') + '.');
    else if (outcome === 'retrying') lines.push('Running again after ' + count(cell.runs.failed, 'failed attempt', 'failed attempts') + '.');
    else if (outcome === 'running') lines.push('Running, on its first attempt.');
    else lines.push('It has not run.');
  } else if (cell.runs) {
    const total = cell.runs.completed + cell.runs.failed + cell.runs.running;
    lines.push(
      total === 0
        ? 'None of its runs has a pod left in the cluster.'
        : 'Its runs have left ' +
            count(total, 'pod', 'pods') +
            ' in the cluster: ' +
            cell.runs.completed +
            ' completed, ' +
            cell.runs.failed +
            ' failed, ' +
            cell.runs.running +
            ' running.',
    );
  } else if (status === 'not-reachable' && silent) {
    lines.push(
      'Its pods are ready, but its Service does not answer: a connection to ' +
        silent.service +
        ' on port ' +
        silent.port +
        (silent.result === 'refused' ? ' was refused.' : ' timed out.') +
        ' The agent only opens a connection and closes it. It sends nothing.',
    );
  } else if (status === 'not-reachable') {
    lines.push('Its pods are ready, but one of its Services does not answer.');
  } else if (status === 'down') {
    lines.push(replicas.ready + ' of ' + count(replicas.desired, 'pod is', 'pods are') + ' ready.');
  } else if (status === 'unsettled' && cell.rolling) {
    lines.push('Rolling out: ' + replicas.ready + ' of ' + count(replicas.desired, 'pod is', 'pods are') + ' ready on the new version.');
  } else if (status === 'unsettled') {
    lines.push(
      'Every pod is ready, but there ' +
        (cell.restarts === 1 ? 'has been 1 restart' : 'have been ' + cell.restarts + ' restarts') +
        '. A pod that has restarted stays unsettled until a clean one takes its place.',
    );
  }
  if (cell.relation) {
    const other = table.columns.filter((candidate) => candidate.name === cell.relation!.environment)[0];
    const name = other ? other.label : cell.relation.environment;
    if (cell.relation.status === 'environment-skipped') {
      lines.push(name + ', the next environment, already runs ' + cell.relation.version + '. This one was skipped.');
    } else {
      lines.push(name + ', the environment before this one, runs ' + cell.relation.version + '.');
    }
  }
  if (lines.length === 0) lines.push('As declared, ready, and in step with the rest of the pipeline.');
  return lines.join(' ');
}

function StatusLine(props: { status: string; text: string; label?: string }) {
  return (
    <div className="status-line">
      <span className={'chip st-' + props.status}>{props.label || statusLabel(props.status)}</span>
      <p>{props.text}</p>
    </div>
  );
}

function Facts(props: { pairs: ([string, string] | null)[] }) {
  return (
    <dl className="facts">
      {props.pairs.map((pair) =>
        pair ? (
          <div key={pair[0]}>
            <dt>{pair[0]}</dt>
            <dd>{pair[1]}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

function uptimeFact(uptime: Summary['uptime']): [string, string] {
  if (!uptime) return ['Uptime', 'no pods running'];
  return [
    'Uptime avg / min / max',
    formatHours(uptime.average) + ' / ' + formatHours(uptime.minimum) + ' / ' + formatHours(uptime.maximum),
  ];
}

// One resource: what is used against what was requested and the limit.
function Meter(props: { name: string; resource: Measure; format: (value: number | null) => string; extra?: string }) {
  const { resource, format } = props;
  const known = resource.use !== null;
  const top = Math.max(resource.use || 0, resource.request, resource.limit);
  const numbers: string[] = [];
  numbers.push(known ? 'using ' + format(resource.use) : 'use not collected');
  numbers.push('request ' + format(resource.request));
  numbers.push('limit ' + format(resource.limit));
  if (props.extra) numbers.push(props.extra);
  const head = (
    <div className="meter-head">
      <span className="meter-name">{props.name}</span>
      <span className="meter-nums">{numbers.join(' · ')}</span>
    </div>
  );
  if (top === 0) return <div className="meter">{head}</div>;
  const scale = top * 1.06;
  const at = (value: number) => Math.min(100, Math.round((value / scale) * 1000) / 10);
  const over = known && resource.request > 0 && (resource.use || 0) > resource.request;
  // A label past the middle hangs to the left of its tick, so it stays inside.
  const tick = (value: number, label: string, isLimit: boolean) => {
    const position = at(value);
    return (
      <i
        key={label}
        className={'tick' + (isLimit ? ' is-limit' : '') + (position > 60 ? ' is-end' : '')}
        style={{ left: position + '%' }}
      >
        <b>{label}</b>
      </i>
    );
  };
  const ticks: ReactNode[] = [];
  if (resource.request > 0 && resource.request === resource.limit) {
    ticks.push(tick(resource.request, 'request = limit', true));
  } else {
    if (resource.request > 0) ticks.push(tick(resource.request, 'request', false));
    if (resource.limit > 0) ticks.push(tick(resource.limit, 'limit', true));
  }
  return (
    <div className="meter">
      {head}
      <div className={'track' + (known ? '' : ' is-unknown')}>
        {known ? <div className={'fill' + (over ? ' is-over' : '')} style={{ width: at(resource.use || 0) + '%' }} /> : null}
        {ticks}
      </div>
    </div>
  );
}

// Said above the meters where the use they show was read at another time
// than the one being looked at, so that nobody takes it for that moment's.
function NotFromThisMoment(props: { readAt: string; at: Date }) {
  const [read, asked] = formatMoments(props.readAt, props.at.toISOString());
  return (
    <p className="use-elsewhen" role="alert">
      <i aria-hidden="true">!</i>
      <span>
        Not from this moment. Data from {read} vs requested at {asked}.
      </span>
      <i aria-hidden="true">!</i>
    </p>
  );
}

// What a pod's volume claims ask for, and what is used of it where known.
function volumeSaid(disk: Measure): string {
  if (!disk.volume) return '';
  if (disk.volumeUse === null || disk.volumeUse === undefined) return 'volume ' + formatSize(disk.volume);
  return 'volume using ' + formatSize(disk.volumeUse) + ' of ' + formatSize(disk.volume);
}

function Meters(props: { summary: Summary; note: string; column: Column; at: Date }) {
  const { cpu, memory, disk } = props.summary;
  const someUse = cpu.use !== null || memory.use !== null || disk.use !== null;
  return (
    <>
      <h3>
        Resources <span className="h-note">{props.note}</span>
      </h3>
      {props.column.useFrom && someUse ? <NotFromThisMoment readAt={props.column.useFrom} at={props.at} /> : null}
      <Meter name="CPU" resource={cpu} format={formatCpu} />
      <Meter name="Memory" resource={memory} format={formatSize} />
      <Meter name="Storage" resource={disk} format={formatSize} extra={volumeSaid(disk)} />
    </>
  );
}

export function Detail(props: DetailProps) {
  const { table, selection, onSelect } = props;
  const group = findGroup(table, selection.unit);
  const at = columnIndex(table, selection.environment);
  const column = at < 0 ? undefined : table.columns[at];
  const row = group && selection.workload ? findWorkloadRow(group, selection.workload) : undefined;

  function body(): ReactNode {
    if (!group || !column) return null;

    if (selection.level === 'product') {
      const cell = group.product.cells[at];
      if (cell.state !== 'data') return null;
      let pods: Pod[] = [];
      let desired = 0;
      let ready = 0;
      let restarts = 0;
      group.workloads.forEach((workload) => {
        const inner = workload.cells[at];
        if (inner.state !== 'data') return;
        // Pods left behind by finished runs are not part of what is serving.
        pods = pods.concat(inner.pods.filter((pod) => !pod.job));
        if (inner.replicas) {
          desired += inner.replicas.desired;
          ready += inner.replicas.ready;
        }
        restarts += inner.restarts;
      });
      const summary = aggregate(pods, table.at);
      const ranked = group.workloads
        .filter((workload) => workload.cells[at].state === 'data')
        .sort((a, b) => {
          const left = a.cells[at] as DataCell;
          const right = b.cells[at] as DataCell;
          const diff = severity(table, right.status) - severity(table, left.status);
          return diff !== 0 ? diff : a.name.localeCompare(b.name);
        });
      return (
        <>
          <StatusLine status={cell.status} text={sentence(table, cell, column, group.product)} />
          <div className="cols">
            <div className="col">
              <Facts
                pairs={[
                  // The grid shows short names. The full ones are here.
                  group.product.fullName ? ['Full name', group.product.fullName] : null,
                  ['Environment', column.name],
                  group.orphan ? ['Found, not declared', String(cell.total)] : ['Version', cell.version || 'unknown'],
                  group.orphan ? null : ['Workloads healthy', cell.healthy + ' of ' + cell.total],
                  ['Pods ready', ready + ' of ' + desired],
                  ['Restarts', String(restarts)],
                  uptimeFact(summary.uptime),
                ]}
              />
            </div>
            <div className="col">
              <Meters summary={summary} note={'summed over ' + count(pods.length, 'pod', 'pods')} column={column} at={table.at} />
            </div>
            <div className="col">
              <h3>
                Workloads <span className="h-note">worst first</span>
              </h3>
              <ul className="lines">
                {ranked.map((workload) => {
                  const inner = workload.cells[at] as DataCell;
                  return (
                    <li key={workload.id}>
                      <button
                        type="button"
                        className="line"
                        onClick={() => onSelect({ ...selection, level: 'workload', workload: workload.id, pod: null })}
                      >
                        <i className={'dot st-' + inner.status} aria-hidden="true" />
                        <span className="line-name">{workload.name}</span>
                        <span className="line-meta">
                          {statusLabel(inner.status)}
                          {inner.version ? ' · ' + inner.version : ''}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </>
      );
    }

    if (!row) return null;
    const cell = row.cells[at];
    if (cell.state !== 'data') return null;
    const pods = cell.pods;

    if (selection.pod) {
      const pod = pods.filter((candidate) => candidate.name === selection.pod)[0];
      if (!pod) return null;
      const up = hoursBetween(pod.startedAt, table.at);
      const lasted = up === null ? '' : formatHours(up);
      const sinceRestart = hoursBetween(pod.lastRestartAt, table.at);
      const lastRestart = sinceRestart === null ? '' : ' The last was ' + formatHours(sinceRestart) + ' ago.';
      let label: string | undefined;
      let text: string;
      if (pod.job && (pod.phase === 'Running' || pod.phase === 'Pending')) {
        const retry = pod.status === 'unsettled';
        label = retry ? 'Retrying' : 'Running';
        text = (retry ? 'Running again after a failed attempt' : 'Running') + (lasted ? ', for ' + lasted + ' so far.' : '.');
      } else if (pod.job) {
        const ended = hoursBetween(pod.finishedAt || pod.startedAt, table.at);
        label = pod.phase === 'Failed' ? 'Failed' : 'Completed';
        text = (pod.phase === 'Failed' ? 'This run failed' : 'This run completed') + (ended === null ? '.' : ' ' + formatHours(ended) + ' ago.');
      } else if (pod.status === 'orphan') {
        text = 'Found in ' + column.label + ' and declared nowhere in it.';
      } else if (pod.terminating) {
        label = 'Stopping';
        text = 'A pod on its way out' + (pod.version ? ', still on version ' + pod.version + '.' : '.');
      } else if (!pod.ready && pod.phase === 'Pending') {
        label = 'Starting';
        text = 'A new pod' + (pod.version ? ' on version ' + pod.version : '') + ', not ready yet.';
      } else if (!pod.ready) {
        text = 'Not ready: ' + podPhase(pod) + ', ' + count(pod.restarts, 'restart', 'restarts') + '.' + (pod.restarts > 0 ? lastRestart : '');
      } else if (pod.restarts > 0) {
        text = 'Ready, after ' + count(pod.restarts, 'restart', 'restarts') + '.' + lastRestart;
      } else {
        text = 'Ready and quiet.';
      }
      return (
        <>
          <StatusLine status={podStatusClass(pod)} text={text} label={label} />
          <div className="cols">
            <div className="col">
              <Facts
                pairs={[
                  ['Environment', column.name],
                  ['Phase', podPhase(pod)],
                  ['Version', pod.version || 'unknown'],
                  pod.job ? ['Job', pod.job] : null,
                  ['Uptime', lasted || 'not started'],
                  ['Restarts', String(pod.restarts)],
                ]}
              />
            </div>
            <div className="col">
              <Meters summary={aggregate([pod], table.at)} note="this pod" column={column} at={table.at} />
            </div>
          </div>
          {pod.lastRestart ? (
            <div className="restart">
              <h3>
                Last restart <span className="h-note">container {pod.lastRestart.container}</span>
              </h3>
              <p>{restartSaid(pod.lastRestart)}</p>
              {pod.lastRestart.message ? (
                <>
                  <p className="label">Termination message:</p>
                  <pre>{pod.lastRestart.message}</pre>
                </>
              ) : null}
            </div>
          ) : null}
        </>
      );
    }

    // A CronJob or Job serves nothing between runs, so its ready counts,
    // restarts and uptime mean nothing, and a sum over the pods its runs left
    // would mean nothing either: its resources are those of its newest pod.
    const runsOnly = !!cell.runs;
    const ranked = rankPods(pods);
    const serving = pods.filter((pod) => !pod.job);
    const summary = aggregate(runsOnly ? ranked.slice(0, 1) : serving, table.at);
    const replicas = cell.replicas;
    const failing = unanswered(cell);
    return (
      <>
        <StatusLine status={cell.status} text={sentence(table, cell, column, row)} />
        <div className="cols">
          <div className="col">
            <Facts
              pairs={[
                ['Environment', column.name],
                ['Version', cell.version || 'unknown'],
                ['Kind', row.kind],
                ['Declared at', row.path || 'nowhere'],
                row.project ? ['From', row.project] : null,
                cell.runs
                  ? ['Pods left', cell.runs.completed + ' completed, ' + cell.runs.failed + ' failed, ' + cell.runs.running + ' running']
                  : null,
                !runsOnly && replicas ? ['Pods ready', replicas.ready + ' of ' + replicas.desired] : null,
                !runsOnly ? ['Restarts', String(cell.restarts)] : null,
                cell.services.length > 0
                  ? [
                      cell.services.length === 1 ? 'Service' : 'Services',
                      cell.services
                        .map((service) => service.name + ' ' + service.ports.map((port) => port.port + ' ' + port.result).join(', '))
                        .join('; '),
                    ]
                  : null,
                failing ? ['Not answering', failing.service + ':' + failing.port] : null,
                runsOnly ? null : uptimeFact(summary.uptime),
              ]}
            />
          </div>
          <div className="col">
            {summary.pods > 0 ? (
              <Meters
                summary={summary}
                note={runsOnly ? 'for each run, from its newest pod' : 'summed over ' + count(summary.pods, 'pod', 'pods')}
                column={column}
                at={table.at}
              />
            ) : (
              <>
                <h3>Resources</h3>
                <p className="gone">No pod is in the cluster to measure.</p>
              </>
            )}
          </div>
          {pods.length > 0 ? (
            <div className="col">
              <h3>
                Pods <span className="h-note">{runsOnly ? 'still in the cluster, newest first' : 'worst first'}</span>
              </h3>
              <ul className="lines">
                {ranked.map((pod) => (
                  <li key={pod.name}>
                    <button type="button" className="line" onClick={() => onSelect({ ...selection, level: 'workload', pod: pod.name })}>
                      <i className={'dot st-' + podStatusClass(pod)} aria-hidden="true" />
                      <span className="line-name">{pod.name}</span>
                      <span className="line-meta">{pod.job ? podSaid(pod, table.at) : podPhase(pod) + ' · ' + podSaid(pod, table.at)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </>
    );
  }

  const atProduct = selection.level === 'product';
  const unitName = group ? group.product.name : selection.unit;
  const workloadName = row ? row.name : selection.workload || '';
  const content = body();
  const separator = (
    <span className="sep" aria-hidden="true">
      /
    </span>
  );

  // Docked under the grid, so the top of the list, which is what matters
  // most, stays in view above it.
  return (
    <section className="detail" aria-label="Detail">
      <header className="detail-head">
        <div className="crumbs">
          <span className="crumb-env" title={selection.environment}>
            {column ? column.label : selection.environment}
          </span>
          {separator}
          {atProduct ? (
            <span className="crumb is-here">{unitName}</span>
          ) : (
            <button type="button" className="crumb" onClick={() => onSelect({ ...selection, level: 'product', workload: null, pod: null })}>
              {unitName}
            </button>
          )}
          {atProduct ? null : separator}
          {atProduct ? null : selection.pod ? (
            <button type="button" className="crumb" onClick={() => onSelect({ ...selection, pod: null })}>
              {workloadName}
            </button>
          ) : (
            <span className="crumb is-here">{workloadName}</span>
          )}
          {selection.pod ? separator : null}
          {selection.pod ? <span className="crumb is-here">{selection.pod}</span> : null}
          {/* Beside what it is of, at the start of the line: the page is
              wider than a narrow screen, and the line's far end is a
              scroll sideways away there. */}
          {props.onMetrics ? (
            <button type="button" className="btn btn-quiet detail-metrics" title="CPU, memory and storage use over time" onClick={props.onMetrics}>
              Metrics
            </button>
          ) : null}
        </div>
        <button type="button" className="x" aria-label="Close detail" onClick={() => onSelect(null)}>
          ✕
        </button>
      </header>
      <div className="detail-body">{content || <p className="gone">Nothing to show here at this point in time.</p>}</div>
    </section>
  );
}
