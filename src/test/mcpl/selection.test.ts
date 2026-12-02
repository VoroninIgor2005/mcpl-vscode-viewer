import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { readMcpl } from '../../mcpl/reader';
import { formatMcplSelection, McplSelectionBounds, renderMcplRows, renderMcplTable } from '../../mcpl/table';

const JSDOM = require('jsdom').JSDOM;
type TestDom = { window: any; close(): void };

function makeFile(): ReturnType<typeof readMcpl> {
  const bytes = new Uint8Array(48 + 4 + 72);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode('MCPL003'), 0);
  bytes[7] = 0x4c;
  view.setUint32(8, 2, true);
  view.setUint32(32, 1, true);
  view.setUint32(40, 36, true);
  view.setUint32(48, 0, true);
  for (let row = 0; row < 2; row += 1) {
    const offset = 52 + row * 36;
    [row + 1, row + 2, row + 3, 0, 0, 1, 1, 1].forEach((value, index) => {
      view.setFloat32(offset + index * 4, value, true);
    });
    view.setInt32(offset + 32, row === 0 ? 2112 : 22, true);
  }
  return readMcpl(bytes);
}

function createViewer(file = makeFile()) {
  const messages: Array<{ type: string; text?: string; format?: string; start?: number; end?: number; requestId?: number; selection?: McplSelectionBounds }> = [];
  const dom = new JSDOM(`${renderMcplTable(file)}<div id="mcpl-context-menu" hidden><button data-format="csv">Copy as CSV</button><button data-format="tsv">Copy as TSV</button><button data-format="psv">Copy as PSV</button></div>`, {
    runScripts: 'outside-only'
  });
  const styles = fs.readFileSync(path.join(process.cwd(), 'media/mcpl-viewer.css'), 'utf8');
  dom.window.document.head.innerHTML = `<style>${styles}</style>`;
  dom.window.document.body.style.setProperty('--mcpl-selection-background', '#cce0ff');
  dom.window.acquireVsCodeApi = () => ({ postMessage: (message: typeof messages[number]) => {
    if (message.type === 'copyRange' && message.selection) {
      messages.push({ type: 'copy', selection: message.selection, format: message.format, text: formatMcplSelection(file, message.selection, message.format as 'csv' | 'tsv' | 'psv') });
    } else {
      messages.push(message);
    }
  } });
  const script = fs.readFileSync(path.join(process.cwd(), 'media/mcpl-viewer.js'), 'utf8');
  dom.window.eval(script);
  return { dom, messages };
}

function cell(dom: TestDom, row: number, col: number): Element {
  const result = dom.window.document.querySelector(`tbody td[data-row="${row}"][data-col="${col}"]`);
  assert.ok(result);
  return result;
}

function copy(dom: TestDom): void {
  dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }));
}

function setRect(element: Element, rect: { left: number; right: number; top: number; bottom: number; width: number; height: number }): void {
  Object.defineProperty(element, 'getBoundingClientRect', { value: () => rect });
}

test('keeps the top-left corner empty, blue headers, and gray selected data cells', () => {
  const { dom } = createViewer();
  const corner = dom.window.document.querySelector('th[data-corner]');
  const heading = dom.window.document.querySelector('thead th[data-col="0"]');
  const value = cell(dom, 0, 0);
  assert.ok(corner);
  assert.ok(heading);
  assert.equal(corner?.textContent, '');
  heading.classList.add('selected');
  value.classList.add('selected');
  const rules = Array.from(dom.window.document.styleSheets[0].cssRules) as CSSRule[];
  const getRule = (selector: string) => rules
    .find(candidate => (candidate as CSSStyleRule).selectorText.replace(/\s+/g, ' ') === selector) as CSSStyleRule | undefined;
  const cellRule = getRule('td.selected');
  const headerRule = getRule('th.selected');
  assert.ok(cellRule);
  assert.ok(headerRule);
  assert.equal(cellRule.style.getPropertyValue('background-color'), 'var(--mcpl-selection-background, #333)');
  assert.equal(cellRule.style.getPropertyPriority('background-color'), 'important');
  assert.equal(headerRule.style.getPropertyValue('background-color'), 'var(--vscode-editor-selectionBackground, var(--mcpl-selection-background, #cce0ff))');
  assert.equal(headerRule.style.getPropertyPriority('background-color'), 'important');
  const focusRule = rules
    .find(candidate => (candidate as CSSStyleRule).selectorText.replace(/\s+/g, ' ') === 'th.selected:focus') as CSSStyleRule | undefined;
  assert.ok(focusRule);
  assert.equal(focusRule.style.getPropertyValue('outline'), 'none');
  dom.window.close();
});

test('copies a selected value with Ctrl+C', () => {
  const { dom, messages } = createViewer();
  cell(dom, 0, 0).dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, bubbles: true }));
  copy(dom);
  assert.equal(messages[0].format, 'tsv');
  assert.equal(messages[0].text, '2112');
  dom.window.close();
});

test('focuses a row number with the native outline', () => {
  const { dom } = createViewer();
  dom.window.document.body.dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, bubbles: true }));
  const rowNumber = cell(dom, 0, -1);
  rowNumber.dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, bubbles: true }));
  assert.equal(dom.window.document.activeElement, rowNumber);
  assert.equal(rowNumber.classList.contains('selected'), true);
  const css = fs.readFileSync(path.join(process.cwd(), 'media/mcpl-viewer.css'), 'utf8');
  assert.match(css, /td:focus\s*\{[^}]*outline:\s*1px auto;/s);
  dom.window.close();
});

test('right-click menu copies a selected row as CSV, TSV, or PSV', () => {
  const expected = {
    csv: '2112, 1.000000e+0, 2.000000e+0, 3.000000e+0, 0.000000, 0.000000, 1.000000,1.000000e+0,1.000000e+0,1',
    tsv: '2112\t 1.000000e+0\t 2.000000e+0\t 3.000000e+0\t 0.000000\t 0.000000\t 1.000000\t1.000000e+0\t1.000000e+0\t1',
    psv: '2112| 1.000000e+0| 2.000000e+0| 3.000000e+0| 0.000000| 0.000000| 1.000000|1.000000e+0|1.000000e+0|1'
  };
  for (const format of ['csv', 'tsv', 'psv'] as const) {
    const { dom, messages } = createViewer();
    cell(dom, 0, -1).dispatchEvent(new dom.window.MouseEvent('contextmenu', { button: 2, clientX: 20, clientY: 20, bubbles: true }));
    const option = dom.window.document.querySelector(`#mcpl-context-menu button[data-format="${format}"]`);
    assert.ok(option);
    option?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    assert.equal(messages[0].format, format);
    assert.equal(messages[0].text, expected[format]);
    dom.window.close();
  }
});

test('copies a selected row without its visual row number', () => {
  const { dom, messages } = createViewer();
  const rowIndex = cell(dom, 0, -1);
  rowIndex.dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, bubbles: true }));
  copy(dom);
  assert.equal(messages[0].text, '2112\t 1.000000e+0\t 2.000000e+0\t 3.000000e+0\t 0.000000\t 0.000000\t 1.000000\t1.000000e+0\t1.000000e+0\t1');
  dom.window.close();
});

test('Ctrl-click selects separate rows for copying', () => {
  const file = makeFile();
  file.particles.push({ ...file.particles[0], pdgcode: 13 });
  file.particleCount = file.particles.length;
  const { dom, messages } = createViewer(file);
  cell(dom, 0, -1).dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, bubbles: true }));
  cell(dom, 2, -1).dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, ctrlKey: true, bubbles: true }));
  assert.equal(cell(dom, 0, 0).classList.contains('selected'), true);
  assert.equal(cell(dom, 1, 0).classList.contains('selected'), false);
  assert.equal(cell(dom, 2, 0).classList.contains('selected'), true);
  copy(dom);
  assert.deepEqual(messages[0].selection?.rows, [0, 2]);
  assert.equal(messages[0].text, '2112\t 1.000000e+0\t 2.000000e+0\t 3.000000e+0\t 0.000000\t 0.000000\t 1.000000\t1.000000e+0\t1.000000e+0\t1\r\n13\t 1.000000e+0\t 2.000000e+0\t 3.000000e+0\t 0.000000\t 0.000000\t 1.000000\t1.000000e+0\t1.000000e+0\t1');
  dom.window.close();
});

test('copies a column with its heading', () => {
  const { dom, messages } = createViewer();
  dom.window.document.querySelector('thead th[data-col="0"]')?.dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, bubbles: true }));
  copy(dom);
  assert.equal(messages[0].text, 'PDG\r\n2112\r\n22');
  dom.window.close();
});

test('dragging across headings selects a range of whole columns', () => {
  const { dom } = createViewer();
  const first = dom.window.document.querySelector('thead th[data-col="0"]');
  const second = dom.window.document.querySelector('thead th[data-col="1"]');
  first?.dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, bubbles: true }));
  second?.dispatchEvent(new dom.window.MouseEvent('mousemove', { bubbles: true }));
  assert.equal(first?.classList.contains('selected'), true);
  assert.equal(second?.classList.contains('selected'), true);
  assert.equal(dom.window.document.querySelector('thead th[data-col="2"]')?.classList.contains('selected'), false);
  assert.equal(cell(dom, 1, 1).classList.contains('selected'), true);
  dom.window.close();
});

test('dragging from a column heading keeps the whole column selected', () => {
  const { dom, messages } = createViewer();
  const heading = dom.window.document.querySelector('thead th[data-col="0"]');
  heading?.dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, bubbles: true }));
  cell(dom, 0, 0).dispatchEvent(new dom.window.MouseEvent('mousemove', { bubbles: true }));
  dom.window.document.dispatchEvent(new dom.window.MouseEvent('mouseup', { bubbles: true }));
  copy(dom);
  assert.equal(messages[0].text, 'PDG\r\n2112\r\n22');
  assert.equal(heading?.classList.contains('selected'), true);
  dom.window.close();
});

test('dragging from a row number keeps the whole row selected', () => {
  const { dom, messages } = createViewer();
  cell(dom, 0, -1).dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, bubbles: true }));
  cell(dom, 0, 1).dispatchEvent(new dom.window.MouseEvent('mousemove', { bubbles: true }));
  dom.window.document.dispatchEvent(new dom.window.MouseEvent('mouseup', { bubbles: true }));
  copy(dom);
  assert.equal(messages[0].text, '2112\t 1.000000e+0\t 2.000000e+0\t 3.000000e+0\t 0.000000\t 0.000000\t 1.000000\t1.000000e+0\t1.000000e+0\t1');
  assert.equal(cell(dom, 0, -1).classList.contains('selected'), true);
  dom.window.close();
});

test('dragging from data through a heading preserves partial range selection', () => {
  const { dom, messages } = createViewer();
  const heading = dom.window.document.querySelector('thead th[data-col="0"]');
  cell(dom, 1, 0).dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, bubbles: true }));
  heading?.dispatchEvent(new dom.window.MouseEvent('mousemove', { bubbles: true }));
  assert.equal(heading?.classList.contains('selected'), true);
  assert.equal(cell(dom, 0, 0).classList.contains('selected'), true);
  assert.equal(cell(dom, 1, 0).classList.contains('selected'), true);
  assert.equal(cell(dom, 0, 1).classList.contains('selected'), false);
  copy(dom);
  assert.equal(messages[0].text, 'PDG\r\n2112\r\n22');
  dom.window.close();
});

test('dragging from data through a row number preserves partial range selection', () => {
  const { dom } = createViewer();
  cell(dom, 0, 1).dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, bubbles: true }));
  cell(dom, 0, -1).dispatchEvent(new dom.window.MouseEvent('mousemove', { bubbles: true }));
  assert.equal(cell(dom, 0, -1).classList.contains('selected'), true);
  assert.equal(cell(dom, 0, 0).classList.contains('selected'), true);
  assert.equal(cell(dom, 0, 1).classList.contains('selected'), true);
  assert.equal(cell(dom, 1, 0).classList.contains('selected'), false);
  dom.window.close();
});

test('copies a dragged rectangular selection as tab-separated rows', () => {
  const { dom, messages } = createViewer();
  cell(dom, 0, 0).dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, bubbles: true }));
  cell(dom, 1, 1).dispatchEvent(new dom.window.MouseEvent('mousemove', { bubbles: true }));
  dom.window.document.dispatchEvent(new dom.window.MouseEvent('mouseup', { bubbles: true }));
  copy(dom);
  assert.equal(messages[0].text, '2112\t 1.000000e+0\r\n22\t 2.000000e+0');
  dom.window.close();
});

test('dragging a column heading edge changes the width of that column', () => {
  const { dom } = createViewer();
  const heading = dom.window.document.querySelector('thead th[data-col="0"]');
  assert.ok(heading);
  setRect(heading, { left: 0, right: 100, top: 0, bottom: 20, width: 100, height: 20 });
  heading.dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, clientX: 98, clientY: 10, bubbles: true }));
  dom.window.document.dispatchEvent(new dom.window.MouseEvent('mousemove', { clientX: 145, clientY: 10, bubbles: true }));
  dom.window.document.dispatchEvent(new dom.window.MouseEvent('mouseup', { button: 0, bubbles: true }));
  for (const cellElement of dom.window.document.querySelectorAll('[data-col="0"]')) {
    assert.equal((cellElement as HTMLElement).style.width, '147px');
  }
  assert.equal(heading.classList.contains('selected'), false);
  dom.window.close();
});

test('dragging a row number edge changes the height of that particle row', () => {
  const { dom } = createViewer();
  const rowIndex = cell(dom, 0, -1);
  setRect(rowIndex, { left: 0, right: 50, top: 20, bottom: 40, width: 50, height: 20 });
  rowIndex.dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, clientX: 25, clientY: 38, bubbles: true }));
  dom.window.document.dispatchEvent(new dom.window.MouseEvent('mousemove', { clientX: 25, clientY: 63, bubbles: true }));
  dom.window.document.dispatchEvent(new dom.window.MouseEvent('mouseup', { button: 0, bubbles: true }));
  assert.equal((rowIndex as HTMLElement).style.height, '45px');
  assert.equal((cell(dom, 0, 0) as HTMLElement).style.height, '45px');
  assert.equal((cell(dom, 1, 0) as HTMLElement).style.height, '');
  dom.window.close();
});

test('virtual scrolling replaces the rendered row window with the requested page', () => {
  const file = makeFile();
  file.particles = Array.from({ length: 500 }, (_, index) => ({ ...file.particles[0], pdgcode: index }));
  file.particleCount = file.particles.length;
  const { dom, messages } = createViewer(file);
  const table = dom.window.document.getElementById('mcpl-table');
  const scrollContainer = dom.window.document.querySelector('.table-wrap');
  const heading = dom.window.document.querySelector('thead th[data-col="0"]');
  heading.dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, bubbles: true }));
  dom.window.document.dispatchEvent(new dom.window.MouseEvent('mouseup', { bubbles: true }));
  assert.equal(dom.window.document.querySelectorAll('tbody tr:not(.virtual-spacer)').length, 160);
  Object.defineProperty(scrollContainer, 'clientHeight', { value: 400 });
  scrollContainer.scrollTop = 6000;
  scrollContainer.dispatchEvent(new dom.window.Event('scroll'));
  const request = messages[0];
  assert.equal(request.type, 'loadRows');
  assert.ok(request.start! > 0);
  assert.ok(request.end! > request.start!);
  dom.window.dispatchEvent(new dom.window.MessageEvent('message', {
    data: {
      type: 'rows',
      start: request.start,
      end: request.end,
      requestId: request.requestId,
      rowsHtml: renderMcplRows(file, request.start!, request.end!)
    }
  }));
  assert.equal(Number(table.dataset.windowStart), request.start);
  assert.equal(Number(dom.window.document.querySelector('tbody tr:not(.virtual-spacer) td[data-row]')?.getAttribute('data-row')), request.start);
  assert.equal(dom.window.document.querySelectorAll('tbody tr:not(.virtual-spacer)').length, 160);
  assert.equal(heading.classList.contains('selected'), true);
  assert.equal(cell(dom, request.start!, 0).classList.contains('selected'), true);
  dom.window.close();
});

test('virtual scrolling can request rows near the end of a 1.56 million particle file', () => {
  const file = makeFile();
  file.particles[0].x = -1;
  file.particles = new Array(1_560_000).fill(file.particles[0]);
  file.particleCount = file.particles.length;
  const { dom, messages } = createViewer(file);
  const scrollContainer = dom.window.document.querySelector('.table-wrap');
  Object.defineProperty(scrollContainer, 'clientHeight', { value: 400 });
  scrollContainer.scrollTop = 14_900_000;
  scrollContainer.dispatchEvent(new dom.window.Event('scroll'));
  const request = messages[0];
  assert.equal(request.type, 'loadRows');
  assert.ok(request.start! > 1_500_000);
  assert.ok(request.end! <= 1_560_000);
  assert.equal(request.end! - request.start!, 160);
  dom.window.dispatchEvent(new dom.window.MessageEvent('message', {
    data: {
      type: 'rows',
      start: request.start,
      end: request.end,
      requestId: request.requestId,
      rowsHtml: renderMcplRows(file, request.start!, request.end!)
    }
  }));
  const topSpacerHeight = Number.parseFloat(dom.window.document.getElementById('mcpl-top-spacer').style.height);
  assert.ok(Number.isInteger(topSpacerHeight));
  assert.ok(topSpacerHeight < 16_000_000);
  assert.equal(dom.window.document.querySelector(`td[data-row="${request.start}"][data-col="1"]`)?.textContent, '-1.000000e+0');
  dom.window.close();
});

test('virtual scrolling calculates visible rows from rendered row heights', () => {
  const file = makeFile();
  file.particles = new Array(1_560_000).fill(file.particles[0]);
  file.particleCount = file.particles.length;
  const { dom, messages } = createViewer(file);
  const table = dom.window.document.getElementById('mcpl-table');
  const scrollContainer = dom.window.document.querySelector('.table-wrap');
  setRect(table.tHead, { left: 0, right: 100, top: 0, bottom: 20, width: 100, height: 20 });
  (Array.from(dom.window.document.querySelectorAll('tbody tr[data-row]')) as Element[]).forEach((row, index) => {
    setRect(row, { left: 0, right: 100, top: 20 + index * 26, bottom: 46 + index * 26, width: 100, height: 26 });
  });
  Object.defineProperty(scrollContainer, 'clientHeight', { value: 400 });
  scrollContainer.scrollTop = 20 + 26 * 130;
  scrollContainer.dispatchEvent(new dom.window.Event('scroll'));
  assert.equal(messages[0].type, 'loadRows');
  assert.equal(messages[0].start, 90);
  dom.window.close();
});

test('copying a virtualized whole column includes values outside the rendered window', () => {
  const file = makeFile();
  file.particles = Array.from({ length: 500 }, (_, index) => ({ ...file.particles[0], pdgcode: index }));
  file.particleCount = file.particles.length;
  const { dom, messages } = createViewer(file);
  dom.window.document.querySelector('thead th[data-col="0"]')?.dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, bubbles: true }));
  copy(dom);
  const copied = messages[0].text?.split('\r\n') ?? [];
  assert.equal(copied.length, 501);
  assert.equal(copied[0], 'PDG');
  assert.equal(copied[copied.length - 1], '499');
  dom.window.close();
});
