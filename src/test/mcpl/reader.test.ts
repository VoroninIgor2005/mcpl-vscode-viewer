import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { gzipSync } from 'zlib';
import { readMcpl } from '../../mcpl/reader';
import { formatMcplSelection, formatMcplValue, getMcplColumnColors, getMcplColumnWidths, renderMcplTable } from '../../mcpl/table';

function makeFile(version = '003'): Uint8Array {
  const bytes = new Uint8Array(48 + 8 + 8 + 28);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode('MCPL'), 0);
  bytes.set(new TextEncoder().encode(version), 4);
  bytes[7] = 0x4c;
  view.setUint32(8, 1, true);
  view.setUint32(16, 0, true);
  view.setUint32(20, 0, true);
  view.setUint32(24, 0, true);
  view.setUint32(28, 0, true);
  view.setUint32(32, 1, true);
  view.setInt32(36, 22, true);
  view.setUint32(40, 28, true);
  view.setUint32(44, 1, true);
  view.setFloat64(48, 2.5, true);
  view.setUint32(56, 4, true);
  bytes.set(new TextEncoder().encode('test'), 60);
  const values = [1, 2, 3, 0.1, 0.2, -5, 4];
  values.forEach((value, index) => view.setFloat32(64 + index * 4, value, true));
  return bytes;
}

function makeFileWithOptionalFields(): Uint8Array {
  const bytes = new Uint8Array(48 + 8 + 8 + 44);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode('MCPL003'), 0);
  bytes[7] = 0x4c;
  view.setUint32(8, 1, true);
  view.setUint32(24, 1, true);
  view.setUint32(28, 1, true);
  view.setUint32(32, 1, true);
  view.setInt32(36, 22, true);
  view.setUint32(40, 44, true);
  view.setUint32(44, 1, true);
  view.setFloat64(48, 2.5, true);
  view.setUint32(56, 4, true);
  bytes.set(new TextEncoder().encode('test'), 60);
  [0.4, 0.5, 0.6, 1, 2, 3, 0.1, 0.2, -5, 4].forEach((value, index) => {
    view.setFloat32(64 + index * 4, value, true);
  });
  view.setUint32(104, 0xfedcba98, true);
  return bytes;
}

test('reads an MCPL 3 particle and unpacks its direction', () => {
  const file = readMcpl(makeFile());
  assert.equal(file.version, 3);
  assert.equal(file.particleCount, 1);
  assert.equal(file.sourceName, 'test');
  assert.deepEqual(file.comments, []);
  const particle = file.particles[0];
  assert.equal(particle.pdgcode, 22);
  assert.deepEqual([particle.x, particle.y, particle.z, particle.time, particle.ekin, particle.weight], [1, 2, 3, 4, 5, 2.5]);
  assert.ok(Math.abs(particle.ux - 0.1) < 1e-6);
  assert.ok(Math.abs(particle.uy - 0.2) < 1e-6);
  assert.ok(Math.abs(particle.uz + Math.sqrt(0.95)) < 1e-6);
});

test('reads gzip-compressed MCPL 3 data', () => {
  const file = readMcpl(gzipSync(makeFile()));
  assert.equal(file.particleCount, 1);
  assert.equal(file.particles[0].pdgcode, 22);
});

test('reads and displays optional polarisation vectors and user flags', () => {
  const file = readMcpl(makeFileWithOptionalFields());
  assert.equal(file.hasPolarisation, true);
  assert.equal(file.hasUserFlags, true);
  file.particles[0].polarisation?.forEach((value, index) => {
    assert.ok(Math.abs(value - [0.4, 0.5, 0.6][index]) < 1e-6);
  });
  assert.equal(file.particles[0].userFlags, 0xfedcba98);
  assert.equal(getMcplColumnColors(file, false).length, 14);
  assert.equal(getMcplColumnWidths(file).length, 14);
  assert.equal(formatMcplSelection(file, {
    minRow: 0, maxRow: 0, minCol: 7, maxCol: 13, includeHeadings: true
  }), 'pol x\tpol y\tpol z\ttime [ms]\tekin [MeV]\tweight\tuser flags\r\n 0.400000\t 0.500000\t 0.600000\t4.000000e+0\t5.000000e+0\t2.5\t4275878552');
  const html = renderMcplTable(file);
  assert.match(html, /pol x/);
  assert.match(html, /pol y/);
  assert.match(html, /pol z/);
  assert.match(html, /user flags/);
  assert.match(html, /0\.400000/);
  assert.match(html, /4275878552/);
});

test('recovers complete records only from uncompressed unfinished files', () => {
  const unfinished = makeFile();
  new DataView(unfinished.buffer).setUint32(8, 0, true);
  const recovered = readMcpl(unfinished);
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.particleCount, 1);
  assert.throws(() => readMcpl(gzipSync(unfinished)), /cannot be recovered/);
});

test('pads positive spatial and direction values for sign alignment', () => {
  for (const key of ['x', 'y', 'z'] as const) {
    assert.equal(formatMcplValue(1.25, key), ' 1.250000e+0');
    assert.equal(formatMcplValue(-1.25, key), '-1.250000e+0');
    assert.equal(formatMcplValue(1, key), ' 1.000000e+0');
    assert.equal(formatMcplValue(1.234567, key), ' 1.234567e+0');
    assert.equal(formatMcplValue(0.123456, key), ' 1.234560e-1');
    assert.equal(formatMcplValue(0.000123456, key), ' 1.234560e-4');
    assert.equal(formatMcplValue(0.00000123456, key), ' 1.234560e-6');
    assert.equal(formatMcplValue(0, key), ' 0.000000e+0');
  }
  for (const key of ['ux', 'uy', 'uz'] as const) {
    assert.equal(formatMcplValue(0.125, key), ' 0.125000');
    assert.equal(formatMcplValue(-0.125, key), '-0.125000');
    assert.equal(formatMcplValue(0, key), ' 0.000000');
  }
  for (const value of [0.125, 0, -0.125]) {
    assert.equal(formatMcplValue(value, 'polarisation'), value >= 0 ? ` ${value.toFixed(6)}` : value.toFixed(6));
  }
  assert.equal(formatMcplValue(0.000003776751, 'time'), '3.776751e-6');
  assert.equal(formatMcplValue(12.5, 'ekin'), '1.250000e+1');
  assert.equal(formatMcplValue(1.25, 'ekin'), '1.250000e+0');
  assert.equal(formatMcplValue(22, 'pdgcode'), '22');
});

test('rejects unsupported versions and truncated files', () => {
  assert.throws(() => readMcpl(makeFile('002')), /Only MCPL format version 3/);
  assert.throws(() => readMcpl(makeFile().subarray(0, 80)), /truncated|size does not match/i);
});

test('measures column widths without overflowing on large particle lists', () => {
  const file = readMcpl(makeFile());
  file.particles = new Array(150_000).fill(file.particles[0]);
  assert.equal(getMcplColumnWidths(file).length, 10);
});

test('renders only the first virtual window for a 1.56 million particle file', () => {
  const file = readMcpl(makeFile());
  file.particles = new Array(1_560_000).fill(file.particles[0]);
  file.particleCount = file.particles.length;
  const html = renderMcplTable(file);
  assert.match(html, /data-row-count="1560000"/);
  assert.match(html, /data-window-end="160"/);
  assert.match(html, /<div id="mcpl-top-spacer"/);
  assert.doesNotMatch(html, /<tr class="virtual-spacer"/);
  assert.equal((html.match(/<tr data-row="\d+"><td tabindex/g) || []).length, 160);
  assert.ok(html.length < 200_000);
});

test('renders a read-only table and escapes metadata', () => {
  const file = readMcpl(makeFile());
  const lightColors = getMcplColumnColors(file, false);
  const darkColors = getMcplColumnColors(file, true);
  const widths = getMcplColumnWidths(file);
  file.sourceName = '<script>alert(1)</script>';
  file.comments.push('<img src=x>');
  const html = renderMcplTable(file);
  assert.equal(lightColors.length, 10);
  assert.equal(widths.length, 10);
  assert.ok(widths[1] >= 'x [cm]'.length);
  assert.notEqual(lightColors[0], lightColors[1]);
  assert.notEqual(lightColors[1], darkColors[1]);
  assert.match(html, /PDG/);
  assert.match(html, /class="index">0<\/td>/);
  assert.match(html, /ekin \[MeV\]/);
  assert.match(html, / 0\.100000<\/td>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /<colgroup><col data-col="-1" class="index"><col data-col="0" class="column-0">/);
  assert.match(html, /Source application/);
  assert.match(html, /Particles/);
  assert.match(html, /MCPL 3\.0/);
  assert.match(html, /class="metadata-comments"/);
  assert.doesNotMatch(html, /contenteditable|<script>|<img/);
});

test('keeps the table viewport sized below scrollable metadata', () => {
  const css = fs.readFileSync(path.join(process.cwd(), 'media', 'mcpl-viewer.css'), 'utf8');
  assert.match(css, /html,\s*body\s*\{[^}]*height:\s*100%;[^}]*overflow:\s*hidden;/s);
  assert.match(css, /header\s*\{[^}]*max-height:\s*30vh;[^}]*overflow:\s*auto;[^}]*scrollbar-gutter:\s*stable;/s);
  assert.match(css, /:root\s*\{[^}]*--mcpl-inline-inset:\s*20px;/s);
  assert.match(css, /header\s*\{[^}]*padding:\s*12px var\(--mcpl-inline-inset\) 8px;/s);
  assert.match(css, /\.table-wrap\s*\{[^}]*box-sizing:\s*border-box;[^}]*flex:\s*1 1 auto;[^}]*min-height:\s*0;[^}]*overflow:\s*auto;[^}]*scrollbar-gutter:\s*stable;/s);
  assert.match(css, /#mcpl-virtual-track\s*\{[^}]*width:\s*calc\(100% - var\(--mcpl-inline-inset\) - var\(--mcpl-inline-inset\)\);[^}]*margin-inline:\s*var\(--mcpl-inline-inset\);/s);
  assert.match(css, /table\s*\{[^}]*box-sizing:\s*border-box;[^}]*width:\s*100%;[^}]*min-width:\s*100%;[^}]*table-layout:\s*fixed;/s);
  assert.match(css, /table\s*\{[^}]*border-collapse:\s*separate;[^}]*border-spacing:\s*0;/s);
  assert.match(css, /th\s*\{[^}]*position:\s*sticky;[^}]*top:\s*0;/s);
});
