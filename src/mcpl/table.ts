import { McplFile } from './reader';

type McplColumn = { key: keyof McplFile['particles'][number]; label: string; component?: 0 | 1 | 2 };

const baseColumns: McplColumn[] = [
  { key: 'pdgcode', label: 'PDG' },
  { key: 'x', label: 'x [cm]' },
  { key: 'y', label: 'y [cm]' },
  { key: 'z', label: 'z [cm]' },
  { key: 'ux', label: 'ux' },
  { key: 'uy', label: 'uy' },
  { key: 'uz', label: 'uz' },
  { key: 'time', label: 'time [ms]' },
  { key: 'ekin', label: 'ekin [MeV]' },
  { key: 'weight', label: 'weight' }
];

function getColumns(file: McplFile): McplColumn[] {
  const columns = [...baseColumns];
  if (file.hasPolarisation) {
    const index = columns.findIndex(column => column.key === 'time');
    columns.splice(index, 0,
      { key: 'polarisation', label: 'pol x', component: 0 },
      { key: 'polarisation', label: 'pol y', component: 1 },
      { key: 'polarisation', label: 'pol z', component: 2 });
  }
  if (file.hasUserFlags) {
    columns.push({ key: 'userFlags', label: 'user flags' });
  }
  return columns;
}

function getColumnValue(particle: McplFile['particles'][number], column: McplColumn): number | undefined {
  const value = particle[column.key];
  if (!Array.isArray(value)) {
    return value;
  }
  return value[column.component ?? 0];
}

export const MCPL_VIRTUAL_WINDOW_SIZE = 160;

export type McplSelectionBounds = {
  minRow: number;
  maxRow: number;
  minCol: number;
  maxCol: number;
  includeHeadings: boolean;
  rows?: number[];
};

const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character] as string));

function columnColor(type: 'empty' | 'integer' | 'float' | 'string', index: number, isDark: boolean): string {
  if (type === 'empty') {
    return isDark ? '#BBB' : '#444';
  }
  const hueBase = type === 'integer' ? 120 : isDark ? 60 : 270;
  const hue = (hueBase + ((index * 17) % 31) - 15 + 360) % 360;
  const saturation = ((index * 7) % 31) - 15 + (isDark ? 60 : 80);
  const lightness = ((index * 13) % 31) - 15 + (isDark ? 70 : 30);
  const k = (n: number) => (n + hue / 30) % 12;
  const a = (saturation / 100) * Math.min(lightness / 100, 1 - lightness / 100);
  const channel = (n: number) => {
    const value = lightness / 100 - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return Math.round(255 * value).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

export function getMcplColumnColors(file: McplFile, isDark: boolean): string[] {
  return getColumns(file).map((column, index) => {
    if (file.particles.length === 0) {
      return columnColor('empty', index, isDark);
    }
    let allIntegers = true;
    let allFinite = true;
    for (const particle of file.particles) {
      const value = getColumnValue(particle, column);
      if (typeof value !== 'number') {
        continue;
      }
      allIntegers &&= Number.isInteger(value);
      allFinite &&= Number.isFinite(value);
      if (!allIntegers && !allFinite) {
        break;
      }
    }
    const type = allIntegers ? 'integer' : allFinite ? 'float' : 'string';
    return columnColor(type, index, isDark);
  });
}

export function formatMcplValue(value: number, key: keyof McplFile['particles'][number]): string {
  if (key === 'pdgcode' || key === 'userFlags') {
    return String(value);
  }
  if (key === 'polarisation') {
    const formatted = value.toFixed(6);
    return value >= 0 ? ` ${formatted}` : formatted;
  }
  if (key === 'time' || key === 'ekin') {
    return value.toExponential(6);
  }
  if (key === 'x' || key === 'y' || key === 'z') {
    if (!Number.isFinite(value)) {
      return String(value);
    }
    const formatted = value.toExponential(6);
    return value >= 0 ? ` ${formatted}` : formatted;
  }
  const formatted = ['ux', 'uy', 'uz'].includes(key)
    ? value.toFixed(6)
    : String(Number(value.toPrecision(6)));
  return ['x', 'y', 'z', 'ux', 'uy', 'uz'].includes(key) && value >= 0 ? ` ${formatted}` : formatted;
}

export function getMcplColumnWidths(file: McplFile): number[] {
  return getColumns(file).map(column => {
    let width = column.label.length;
    for (const particle of file.particles) {
      const value = getColumnValue(particle, column);
      if (typeof value === 'number') {
        width = Math.max(width, formatMcplValue(value, column.key).length);
      }
      if (width >= 100) {
        return 100;
      }
    }
    return width;
  });
}

export type McplCopyFormat = 'csv' | 'tsv' | 'psv';

export function formatMcplSelection(file: McplFile, selection: McplSelectionBounds, format: McplCopyFormat = 'tsv'): string {
  const columns = getColumns(file);
  const delimiter = format === 'csv' ? ',' : format === 'psv' ? '|' : '\t';
  const encode = (value: string) => format === 'csv' && /[",\r\n]/.test(value)
    ? `"${value.replace(/"/g, '""')}"`
    : value;
  const firstColumn = Math.max(0, selection.minCol);
  const lastColumn = Math.min(columns.length - 1, selection.maxCol);
  if (firstColumn > lastColumn) {
    return '';
  }
  const lines: string[] = [];
  if (selection.includeHeadings || selection.minRow < 0) {
    lines.push(columns.slice(firstColumn, lastColumn + 1).map(column => encode(column.label)).join(delimiter));
  }
  const appendRow = (row: number) => {
    const values = columns.slice(firstColumn, lastColumn + 1).map(column => {
      const particle = file.particles[row];
      const value = getColumnValue(particle, column);
      return encode(typeof value === 'number' ? formatMcplValue(value, column.key) : '');
    });
    lines.push(values.join(delimiter));
  };
  if (selection.rows) {
    [...new Set(selection.rows)]
      .filter(row => row >= 0 && row < file.particles.length)
      .sort((a, b) => a - b)
      .forEach(appendRow);
  } else {
    for (let row = Math.max(0, selection.minRow); row <= Math.min(file.particles.length - 1, selection.maxRow); row += 1) {
      appendRow(row);
    }
  }
  return lines.join('\r\n');
}

export function renderMcplRows(file: McplFile, start: number, end: number): string {
  const columns = getColumns(file);
  const first = Math.max(0, Math.min(file.particles.length, Math.floor(start)));
  const last = Math.max(first, Math.min(file.particles.length, Math.floor(end)));
  const rows: string[] = [];
  for (let index = first; index < last; index += 1) {
    const particle = file.particles[index];
    const cells = columns.map((column, columnIndex) => {
      const value = getColumnValue(particle, column);
      const formatted = typeof value === 'number' ? formatMcplValue(value, column.key) : '';
      return `<td tabindex="0" data-row="${index}" data-col="${columnIndex}" class="column-${columnIndex}">${formatted}</td>`;
    }).join('');
    rows.push(`<tr data-row="${index}"><td tabindex="0" data-row="${index}" data-col="-1" class="index">${index}</td>${cells}</tr>`);
  }
  return rows.join('');
}

export function renderMcplTable(file: McplFile): string {
  const columns = getColumns(file);
  const end = Math.min(file.particles.length, MCPL_VIRTUAL_WINDOW_SIZE);
  const rows = renderMcplRows(file, 0, end);
  const comments = file.comments.length
    ? `<details class="metadata-item metadata-comments"><summary>Comments <span>${file.comments.length}</span></summary><ul>${file.comments.map(comment => `<li>${escapeHtml(comment)}</li>`).join('')}</ul></details>`
    : '';
  const coloredHeadings = columns.map((column, index) => `<th tabindex="0" data-row="-1" data-col="${index}" class="column-${index}">${column.label}</th>`).join('');
  const columnGroup = `<colgroup><col data-col="-1" class="index">${columns.map((_, index) => `<col data-col="${index}" class="column-${index}">`).join('')}</colgroup>`;
  const countLabel = file.recovered ? `Recovered ${file.particleCount.toLocaleString()}` : file.particleCount.toLocaleString();
  const sourceName = escapeHtml(file.sourceName || 'Unknown application');
  return `<header class="file-metadata"><div class="metadata-item metadata-source"><span class="metadata-label">Source application</span><strong class="metadata-value">${sourceName}</strong></div><div class="metadata-item"><span class="metadata-label">Particles</span><strong class="metadata-value">${countLabel}</strong></div><div class="metadata-item"><span class="metadata-label">Format</span><strong class="metadata-value">MCPL 3.0</strong></div>${comments}</header><div class="table-wrap"><div id="mcpl-virtual-track"><div id="mcpl-top-spacer" class="virtual-spacer" aria-hidden="true"></div><table id="mcpl-table" data-row-count="${file.particles.length}" data-window-start="0" data-window-end="${end}">${columnGroup}<thead><tr><th tabindex="0" data-corner="true" data-col="-1" class="index"></th>${coloredHeadings}</tr></thead><tbody id="mcpl-rows">${rows}</tbody></table><div id="mcpl-bottom-spacer" class="virtual-spacer" aria-hidden="true"></div></div></div>`;
}
