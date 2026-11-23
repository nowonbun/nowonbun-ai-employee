import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { internalTools, internalAnnotations } from './internal-tools.js';
import { randomUUID } from 'node:crypto';

const endpoint = process.env.AI_EMPLOYEE_MCP_URL;
const token = process.env.AI_EMPLOYEE_MCP_TOKEN;
if (!endpoint || !token) throw new Error('MCP connection is not configured');
const url = new URL('/internal/mcp', endpoint);
if (
  url.protocol !== 'http:' ||
  !['127.0.0.1', 'localhost'].includes(url.hostname)
)
  throw new Error('MCP endpoint must be loopback HTTP');

async function call(
  tool: string,
  args: Record<string, unknown>
): Promise<unknown> {
  const callId = randomUUID();
  const observe = async (body: Record<string, unknown>) => {
    try {
      const response = await fetch(new URL('/internal/mcp-observation', url), {
        method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ callId, ...body }), signal: AbortSignal.timeout(2000),
      });
      if (!response.ok) process.stderr.write('MCP 지표 부분 수집: 관측 저장 실패\n');
    } catch { process.stderr.write('MCP 지표 부분 수집: 관측 서버 접근 실패\n'); }
  };
  await observe({ phase: 'start', tool, targetId: tool === 'task_delegate' ? args.worker_id : null });
  const started = performance.now();
  let status = 'failed', errorCode: string | null = null;
  try {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ callId, tool, args }),
    signal: AbortSignal.timeout(8000),
  });
  const value = (await response.json()) as unknown;
  if (!response.ok) {
    errorCode = 'MCP_RESPONSE_ERROR';
    throw new Error(
      `MCP ${tool}: ${JSON.stringify(value)}。응답 상태가 불분명하면 같은 idempotency_key로 조회·재전송하세요.`
    );
  }
  status = 'success';
  return value;
  } catch (error) {
    errorCode ??= error instanceof Error && error.name === 'TimeoutError' ? 'TIMEOUT' : 'TRANSPORT_ERROR';
    throw error;
  } finally {
    await observe({ phase: 'end', status, durationMs: performance.now() - started, errorCode });
  }
}
const output = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value) }],
});
const server = new McpServer({ name: 'ai-employee-system', version: '0.1.0' });

for (const [name, spec] of Object.entries(internalTools)) {
  server.registerTool(name, { description: spec.description, inputSchema: spec.schema.shape, annotations: internalAnnotations(name) },
    async (args) => output(await call(name, args)));
}

await server.connect(new StdioServerTransport());
