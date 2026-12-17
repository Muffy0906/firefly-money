// Types for app/agent.js (plain JavaScript run by nginx's njs), so the tests can import it.
// r is the njs request object nginx hands each handler.
declare const agent: {
  mcp(r: unknown): Promise<void>,
  rest(r: unknown): Promise<void>,
  admin(r: unknown): void,
  changes(): string,
};
export default agent;
