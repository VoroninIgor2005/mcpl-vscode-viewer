import * as path from 'path';
import { randomBytes } from 'crypto';
import * as vscode from 'vscode';
import { McplFile, readMcpl } from './reader';
import { formatMcplSelection, getMcplColumnColors, getMcplColumnWidths, McplCopyFormat, McplSelectionBounds, renderMcplRows, renderMcplTable } from './table';

const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character] as string));

class McplDocument implements vscode.CustomDocument {
  constructor(readonly uri: vscode.Uri) {}
  dispose(): void {}
}

export class McplViewerProvider implements vscode.CustomReadonlyEditorProvider<McplDocument> {
  static readonly viewType = 'mcpl.viewer';

  constructor(private readonly context: vscode.ExtensionContext) {}

  openCustomDocument(uri: vscode.Uri): McplDocument {
    return new McplDocument(uri);
  }

  async resolveCustomEditor(document: McplDocument, panel: vscode.WebviewPanel): Promise<void> {
    panel.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.file(path.join(this.context.extensionPath, 'media'))]
    };
    const style = panel.webview.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, 'media', 'mcpl-viewer.css')));
    const script = panel.webview.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, 'media', 'mcpl-viewer.js')));
    let file: McplFile | undefined;
    panel.webview.onDidReceiveMessage(async message => {
      if (message?.type === 'loadRows' && file && Number.isSafeInteger(message.start) && Number.isSafeInteger(message.end) && Number.isSafeInteger(message.requestId)) {
        const start = Math.max(0, Math.min(file.particles.length, message.start));
        const end = Math.max(start, Math.min(file.particles.length, message.end));
        await panel.webview.postMessage({
          type: 'rows',
          start,
          end,
          requestId: message.requestId,
          rowsHtml: renderMcplRows(file, start, end)
        });
        return;
      }
      if (message?.type !== 'copyRange' || !file || !message.selection || typeof message.selection !== 'object') {
        return;
      }
      const particleCount = file.particles.length;
      const format: McplCopyFormat = ['csv', 'tsv', 'psv'].includes(message.format) ? message.format : 'tsv';
      const selection = message.selection as Partial<McplSelectionBounds>;
      if (![selection.minRow, selection.maxRow, selection.minCol, selection.maxCol].every(Number.isSafeInteger) || typeof selection.includeHeadings !== 'boolean') {
        return;
      }
      if (selection.rows !== undefined && (!Array.isArray(selection.rows) || !selection.rows.every(row => Number.isSafeInteger(row) && row >= 0 && row < particleCount))) {
        return;
      }
      try {
        await vscode.env.clipboard.writeText(formatMcplSelection(file, selection as McplSelectionBounds, format));
      } catch {
        void vscode.window.showErrorMessage('MCPL Viewer: Unable to copy the selected values.');
      }
    });
    const nonce = randomBytes(16).toString('hex');
    const editorConfig = vscode.workspace.getConfiguration('editor');
    const fontFamily = editorConfig.get<string>('fontFamily', 'Menlo')
      .replace(/[^\w\s,'"-]/g, '').trim() || 'Menlo';
    const fontSize = editorConfig.get<number>('fontSize', 14);
    const cellPadding = 4;
    const theme = vscode.window.activeColorTheme.kind;
    const isDark = theme === vscode.ColorThemeKind.Dark || theme === vscode.ColorThemeKind.HighContrast;
    const baseStyle = `body{font-family:${fontFamily};font-size:${fontSize}px;--mcpl-table-border:${isDark ? '#555' : '#ccc'};--mcpl-header-background:${isDark ? '#1e1e1e' : '#fff'};--mcpl-selection-background:${isDark ? '#333' : '#cce0ff'}}th,td{padding:${cellPadding}px 8px}.index{color:#888}`;
    try {
      const data = await vscode.workspace.fs.readFile(document.uri);
      file = readMcpl(data);
      const colors = getMcplColumnColors(file, isDark);
      const widths = getMcplColumnWidths(file);
      const indexWidth = Math.max(4, String(Math.max(1, file.particleCount + 1)).length + 1);
      const sizedIndexWidth = indexWidth + 2;
      const sizedWidths = widths.map(width => width + 2);
      const totalWidth = sizedIndexWidth + sizedWidths.reduce((sum, width) => sum + width, 0);
      const customStyle = baseStyle + `table{min-width:${totalWidth}ch}.index{width:${sizedIndexWidth / totalWidth * 100}%;max-width:100ch}` + colors.map((color, index) => `.column-${index}{color:${color};width:${sizedWidths[index] / totalWidth * 100}%;max-width:100ch}`).join('');
      panel.webview.html = this.html(panel.webview, style, script, renderMcplTable(file), customStyle, nonce);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      panel.webview.html = this.html(panel.webview, style, script, `<main class="error">${escapeHtml(message)}</main>`, baseStyle, nonce);
    }
  }

  private html(webview: vscode.Webview, style: vscode.Uri, script: vscode.Uri, body: string, customStyle: string, nonce: string): string {
    return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'nonce-${nonce}'; script-src ${webview.cspSource} 'nonce-${nonce}';"><link rel="stylesheet" href="${style}"><style nonce="${nonce}">${customStyle}</style><title>MCPL Viewer</title></head><body>${body}<div id="mcpl-context-menu" hidden><button type="button" data-format="csv">Copy as CSV</button><button type="button" data-format="tsv">Copy as TSV</button><button type="button" data-format="psv">Copy as PSV</button></div><script nonce="${nonce}" src="${script}"></script></body></html>`;
  }
}
