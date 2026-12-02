import * as vscode from 'vscode';
import { McplViewerProvider } from './mcpl/viewer';

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(
      McplViewerProvider.viewType,
      new McplViewerProvider(context)
    )
  );
}
