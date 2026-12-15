// Copyright 2026 Andre Cipriani Bandarra
// SPDX-License-Identifier: Apache-2.0

import type { Tool, ToolCallContext, ToolDefinition } from '../Tool';
import type { ToolBindings } from '../wireTools';

/** How long the module-list probe may run before giving up. */
const PROBE_TIMEOUT_MS = 5000;

/**
 * Implements the `list_installed_modules` tool: reports which
 * MicroPython modules are available on the connected board by
 * running `help('modules')` on it and returning the raw output.
 *
 * Spec: docs/superpowers/specs/2026-07-07-docs-context-design.md
 * Section 1 (`list_installed_modules`).
 */
export class ListInstalledModulesTool implements Tool {
  constructor(private readonly getBindings: () => ToolBindings) {}

  definition(): ToolDefinition {
    return {
      name: 'list_installed_modules',
      description:
        'Lists every MicroPython module available on the connected ' +
        'board, including vendor and community modules such as ' +
        'presto, picographics, and neopixel. Call this before ' +
        'writing imports when you are unsure whether a module is ' +
        "available. Returns the raw output of help('modules').",
      parameters: { type: 'object', properties: {} },
      scope: 'read',
      requiresApproval: false,
    };
  }

  async call(_args: unknown, ctx: ToolCallContext): Promise<string> {
    let run: ReturnType<ToolBindings['runCode']>;
    try {
      run = this.getBindings().runCode("help('modules')");
    } catch (error) {
      if (error instanceof Error && error.message.includes('Not connected')) {
        return 'Board not connected. Connect a board and try again.';
      }
      throw error;
    }
    // Race the run against a timeout and against abort, so a hung
    // board or a cancelled turn doesn't block the tool forever.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), PROBE_TIMEOUT_MS);
    });
    const aborted = new Promise<never>((_resolve, reject) => {
      const onAbort = () => reject(new Error('aborted'));
      if (ctx.signal?.aborted) {
        onAbort();
      } else {
        ctx.signal?.addEventListener('abort', onAbort, { once: true });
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
      // The probe may still settle later; swallow its rejection so
      // it doesn't surface as an unhandled promise rejection.
      run.catch(() => {});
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
