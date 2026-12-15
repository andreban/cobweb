// Copyright 2026 Andre Cipriani Bandarra
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ListInstalledModulesTool } from './ListInstalledModulesTool';
import type { ToolBindings } from '../wireTools';

function makeBindings(overrides: Partial<ToolBindings> = {}): ToolBindings {
  return {
    editor: {
      getActiveFile: () => null,
      getActiveFileContent: () => null,
      getOpenFiles: () => [],
      openFile: async () => {},
      applyEdit: async () => {},
      getCursor: () => null,
      getSelection: () => null,
    },
    deviceFs: {
      listFiles: async () => [],
      readFile: async () => new Uint8Array(),
      writeFile: async () => {},
      deleteFile: async () => {},
      renameFile: async () => {},
      mkdir: async () => {},
    },
    runCode: async () => ({ stdout: '', stderr: '' }),
    fetchUrl: async () => '',
    ...overrides,
  };
}

describe('ListInstalledModulesTool', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('defines a read-only tool that needs no approval', () => {
    const tool = new ListInstalledModulesTool(() => makeBindings());
    const definition = tool.definition();
    expect(definition.name).toBe('list_installed_modules');
    expect(definition.scope).toBe('read');
    expect(definition.requiresApproval).toBe(false);
    expect(definition.parameters).toEqual({
      type: 'object',
      properties: {},
    });
  });

  it("returns help('modules') output verbatim", async () => {
    const stdout = '__main__          builtins          gc\n';
    const runCode = vi.fn(async () => ({ stdout, stderr: '' }));
    const tool = new ListInstalledModulesTool(() =>
      makeBindings({ runCode }),
    );
    await expect(tool.call({}, {})).resolves.toBe(stdout);
    expect(runCode).toHaveBeenCalledWith("help('modules')");
  });

  it('reports when no board is connected', async () => {
    const tool = new ListInstalledModulesTool(() =>
      makeBindings({
        runCode: async () => {
          throw new Error('Not connected');
        },
      }),
    );
    await expect(tool.call({}, {})).resolves.toContain('Board not connected');
  });

  it('reports stderr from the probe', async () => {
    const tool = new ListInstalledModulesTool(() =>
      makeBindings({
        runCode: async () => ({ stdout: '', stderr: 'Traceback: boom\n' }),
      }),
    );
    await expect(tool.call({}, {})).resolves.toBe(
      'Module list unavailable: Traceback: boom',
    );
  });

  it('reports an empty probe response', async () => {
    const tool = new ListInstalledModulesTool(() =>
      makeBindings({
        runCode: async () => ({ stdout: '\n', stderr: '' }),
      }),
    );
    await expect(tool.call({}, {})).resolves.toBe(
      'Module list unavailable: empty response.',
    );
  });

  it('rejects when the call is aborted', async () => {
    const controller = new AbortController();
    const tool = new ListInstalledModulesTool(() =>
      makeBindings({
        runCode: () => new Promise(() => {}),
      }),
    );
    const result = tool.call({}, { signal: controller.signal });
    controller.abort();
    await expect(result).rejects.toThrow('aborted');
  });

  it('times out when the probe hangs', async () => {
    const tool = new ListInstalledModulesTool(() =>
      makeBindings({
        runCode: () => new Promise(() => {}),
      }),
    );
    const result = tool.call({}, {});
    await vi.advanceTimersByTimeAsync(5000);
    await expect(result).resolves.toBe(
      'Module list unavailable: probe timed out.',
    );
  });
});
