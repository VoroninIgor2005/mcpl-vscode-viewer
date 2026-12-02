import assert from 'node:assert/strict';
import Module from 'module';
import test from 'node:test';

const registrations: Array<{ viewType: string; provider: unknown }> = [];
const originalRequire = Module.prototype.require;
Module.prototype.require = function (id: string) {
  if (id === 'vscode') {
    return {
      window: {
        registerCustomEditorProvider: (viewType: string, provider: unknown) => {
          registrations.push({ viewType, provider });
          return { dispose() {} };
        }
      }
    };
  }
  return originalRequire.apply(this, arguments as any);
};
import { activate } from '../extension';
Module.prototype.require = originalRequire;

test('registers the read-only MCPL editor', () => {
  const context = { subscriptions: [] as Array<{ dispose(): void }> };
  activate(context as any);
  assert.equal(registrations.length, 1);
  assert.equal(registrations[0].viewType, 'mcpl.viewer');
  assert.equal(context.subscriptions.length, 1);
});
