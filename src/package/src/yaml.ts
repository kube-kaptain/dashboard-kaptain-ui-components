// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// Writes a JSON value out as YAML, for showing the config. It covers what
// JSON can hold and nothing more, which is why it is here and not a library.

const PLAIN = /^[A-Za-z_][A-Za-z0-9_./-]*( [A-Za-z0-9_./-]+)*$/;
// Words YAML would read as something other than a string.
const RESERVED = /^(true|false|yes|no|on|off|null|~|y|n)$/i;

function scalar(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  const text = String(value);
  if (text !== '' && PLAIN.test(text) && !RESERVED.test(text)) return text;
  return JSON.stringify(text);
}

function isMap(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEmpty(value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0;
  if (isMap(value)) return Object.keys(value).length === 0;
  return false;
}

function write(value: unknown, indent: string, lines: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((item) => {
      if (isEmpty(item)) {
        lines.push(indent + '- ' + (Array.isArray(item) ? '[]' : '{}'));
      } else if (Array.isArray(item) || isMap(item)) {
        // The first line of what is inside shares the dash's line.
        const inner: string[] = [];
        write(item, indent + '  ', inner);
        lines.push(indent + '- ' + inner[0].slice(indent.length + 2));
        inner.slice(1).forEach((line) => lines.push(line));
      } else {
        lines.push(indent + '- ' + scalar(item));
      }
    });
    return;
  }
  if (isMap(value)) {
    Object.keys(value).forEach((key) => {
      const item = value[key];
      const name = indent + scalar(key) + ':';
      if (isEmpty(item)) {
        lines.push(name + ' ' + (Array.isArray(item) ? '[]' : '{}'));
      } else if (Array.isArray(item)) {
        lines.push(name);
        write(item, indent + '  ', lines);
      } else if (isMap(item)) {
        lines.push(name);
        write(item, indent + '  ', lines);
      } else {
        lines.push(name + ' ' + scalar(item));
      }
    });
    return;
  }
  lines.push(indent + scalar(value));
}

export function toYaml(value: unknown): string {
  if (isEmpty(value)) return Array.isArray(value) ? '[]\n' : '{}\n';
  const lines: string[] = [];
  write(value, '', lines);
  return lines.join('\n') + '\n';
}
