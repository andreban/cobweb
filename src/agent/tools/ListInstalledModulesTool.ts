/*
 * Copyright 2026 Andre Bandarra
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import type { Tool, ToolCallContext, ToolDefinition } from '../Tool';
import type { BoardBindings, BoardBindingsGetter } from './types';

const PROBE_TIMEOUT_MS = 5000;

/**
 * Implements the `list_installed_modules` tool: reports which
 * MicroPython modules are available on the connected board by
 * running `help('modules')` on it and returning the raw output.
 */
export class ListInstalledModulesTool implements Tool {
  readonly definition: ToolDefinition = {
    name: 'list_installed_modules',
    description:
      'Lists every MicroPython module available on the connected board, ' +
      'including vendor and community modules such as presto, ' +
      'picographics, and neopixel. Call this before writing imports ' +
      'when you are unsure whether a module is available. Returns ' +
      "the raw output of help('modules').",
    parameters: { type: 'object', properties: {} },
    scope: 'read',
    requiresApproval: false,
  };

  constructor(private readonly getBindings: BoardBindingsGetter) {}

  async call(_args: unknown, ctx: ToolCallContext): Promise<string> {
    let bindings: BoardBindings;
    try {
      bindings = this.getBindings();
    } catch (error) {
      if (error instanceof Error && error.message.includes('Not connected')) {
        return 'Board not connected. Connect a board and try again.';
      }
      throw error;
    }
    const run = bindings.runCode("help('modules')");
    // Race the run against a timeout and against abort, so a hung
    // board or a cancelled turn doesn't block the tool forever.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), PROBE_TIMEOUT_MS);
    });
    const aborted = new Promise<never>((_resolve, reject) => {
      const onAbort = () => reject(new Error('aborted'));
      if (ctx.signal.aborted) {
        onAbort();
      } else {
        ctx.signal.addEventListener('abort', onAbort, { once: true });
      }
    });
    let outcome: Awaited<typeof run> | 'timeout';
    try {
      outcome = await Promise.race([run, timeout, aborted]);
    } catch (error) {
      if (error instanceof Error && error.message.includes('Not connected')) {
        return 'Board not connected. Connect a board and try again.';
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
    if (outcome === 'timeout') {
      return 'Module list unavailable: probe timed out.';
    }
    const { stdout, stderr } = outcome;
    if (stderr) {
      return `Module list unavailable: ${stderr.trim()}`;
    }
    if (!stdout.trim()) {
      return 'Module list unavailable: empty response.';
    }
    return stdout;
  }
}
