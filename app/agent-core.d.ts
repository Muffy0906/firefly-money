// Types for app/agent-core.js (plain JavaScript that also runs in nginx's njs), so the app and the tests can import it.
export type Ff = (method: string, path: string, query: string, body?: unknown) => Promise<{ status: number, data: any }>;
export type Ctx = { scope: 'read' | 'write', ff: Ff, wrote?: (e: { tool: string, what: string, status: number, ok: boolean }) => unknown };
export type ToolResult = { content: { type: 'text', text: string }[], isError?: boolean };
declare const core: {
  VERSION: string,
  INSTRUCTIONS: string,
  RESOURCES: Record<string, string>,
  TOOLS: { name: string, write: boolean, desc: string }[],
  listTools(scope: string): { name: string, description: string, inputSchema: unknown, annotations: Record<string, boolean> }[],
  callTool(name: string, args: unknown, ctx: Ctx): Promise<ToolResult>,
  rpc(msg: unknown, ctx: Ctx): Promise<Record<string, any> | null>,
  restPath(method: string, path: string, scope: string): { path?: string, error?: string, status?: number, write?: boolean },
  slim(x: unknown): any,
};
export default core;
