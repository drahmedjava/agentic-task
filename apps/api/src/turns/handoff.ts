import { getToolName, isToolUIPart, type UIMessage } from 'ai';

// Enough for the gist of a long chat, small next to a model's context.
const MAX_TRANSCRIPT_CHARS = 12_000;

/**
 * A fresh agent session in a chat that already has history (after switching agent or
 * model, or when the old session couldn't be resumed) knows nothing of it. Its first
 * message gets a short transcript of the chat in front. Only the agent sees this; the
 * saved message is unchanged.
 */
export function withHandoff(message: UIMessage, earlier: UIMessage[]): UIMessage {
  const transcript = earlier.map(describe).filter(Boolean).join('\n\n');
  if (!transcript) return message;
  const recent = transcript.length > MAX_TRANSCRIPT_CHARS ? `…${transcript.slice(-MAX_TRANSCRIPT_CHARS)}` : transcript;
  const intro = [
    'You are continuing a project that was started earlier in this chat, possibly by another agent.',
    'Its files are in the workspace. The conversation so far (oldest first, may be shortened):',
    '',
    recent,
    '',
    "The user's new message follows.",
  ].join('\n');
  return { ...message, parts: [{ type: 'text', text: intro }, ...message.parts] };
}

function describe(message: UIMessage): string {
  if (message.role === 'system') {
    const part = message.parts.find((p) => p.type === 'data-switch') as { data?: { to?: { harness: string; model: string } } } | undefined;
    return part?.data?.to ? `[The user switched the agent to ${part.data.to.harness} · ${part.data.to.model}]` : '';
  }
  const lines: string[] = [];
  for (const part of message.parts) {
    if (part.type === 'text' && part.text.trim()) lines.push(part.text.trim());
    else if (part.type === 'file') lines.push(`[attached ${part.filename ?? 'a file'}]`);
    else if (isToolUIPart(part)) lines.push(`[used tool: ${getToolName(part)}]`);
  }
  return lines.length ? `${message.role === 'user' ? 'User' : 'Agent'}: ${lines.join('\n')}` : '';
}
