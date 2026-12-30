// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// The Kaptain dashboard's UI as React components. Most hosts want only
// Dashboard, and style.css beside it. The rest is here for a host that lays
// the page out its own way.

export { Dashboard } from './Dashboard';
export type { DashboardProps } from './Dashboard';

export { ApiError, NetworkError, SignedOutError, createClient } from './client';
export type { DashboardClient, Fetch, Moment, TimeWindow } from './client';

export { DEFAULT_VIEW, viewFromQuery, viewToQuery } from './view';
export type { Selection, ThemeChoice, View } from './view';

export { Foot, Masthead, Segmented, Tabs, Toolbar } from './components/Chrome';
export { Detail } from './components/Detail';
export { Grid } from './components/Grid';
export { ConfigSheet, HelpSheet } from './components/Sheets';
export { Metrics } from './components/Metrics';
export { TimeBar } from './components/TimeBar';
export { TimeGraph } from './components/TimeGraph';
export { UseGraph } from './components/UseGraph';

export { useDashboardData } from './useDashboardData';
export type { DashboardData, DashboardQuery } from './useDashboardData';
export { useTimeline } from './useTimeline';
export type { TimelineQuery, TimelineRead } from './useTimeline';
export { useUse } from './useUse';
export type { UseAsked, UseRead } from './useUse';
export { useBarScale } from './useBarScale';
export type { UseSubject } from './usegraph';
export type { Scale, ScaleKind } from './timeline';
export type { Direction } from './components/TimeBar';
export type { Zone } from './format';

export { aggregate, buildTable, comparator, legendCounts, severity, stats, statusLabel, worstStatus } from './table';
export type { Cell, Column, DataCell, Group, Row, Stats, Summary, Table } from './table';
export { cellParts, columnWidths, visibleRows } from './rows';
export type { ColumnWidth, Entry, Mode, RowsView } from './rows';
export { toYaml } from './yaml';

export type * from './types';
