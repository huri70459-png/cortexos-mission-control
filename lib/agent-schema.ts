import { Type, type Schema } from '@google/genai';

export const agentDecisionSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    thought: {
      type: Type.STRING,
      description: 'One concise sentence explaining the next step.',
    },
    is_final: {
      type: Type.BOOLEAN,
      description: 'True when the task is complete or cannot proceed.',
    },
    tool_name: {
      type: Type.STRING,
      description:
        'Tool to call: execute_powershell, execute_bash, read_file, get_system_info, or "none" when is_final is true.',
    },
    arguments: {
      type: Type.OBJECT,
      description:
        'Tool arguments. execute_powershell/execute_bash: { "script": string, "timeout_ms"?: number }. read_file: { "path": string }. get_system_info: {}.',
      properties: {
        script: { type: Type.STRING },
        timeout_ms: { type: Type.INTEGER },
        path: { type: Type.STRING },
      },
    },
    final_answer: {
      type: Type.STRING,
      description: 'Final answer for the operator when is_final is true, otherwise empty string.',
    },
  },
  required: ['thought', 'is_final', 'tool_name', 'arguments', 'final_answer'],
};

export interface AgentDecision {
  thought: string;
  isFinal: boolean;
  toolName: string;
  arguments: Record<string, unknown>;
  finalAnswer: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseAgentDecision(value: unknown): AgentDecision {
  if (!isRecord(value)) {
    throw new Error('Agent step response was not a JSON object.');
  }
  const thought = typeof value.thought === 'string' ? value.thought.trim().slice(0, 600) : '';
  const isFinal = value.is_final === true;
  const rawTool = typeof value.tool_name === 'string' ? value.tool_name.trim() : '';
  const toolName = rawTool && rawTool.toLowerCase() !== 'none' ? rawTool : '';
  const args = isRecord(value.arguments) ? value.arguments : {};
  const finalAnswer =
    typeof value.final_answer === 'string' ? value.final_answer.trim().slice(0, 4000) : '';
  return {
    thought,
    isFinal: isFinal || !toolName,
    toolName: isFinal ? '' : toolName,
    arguments: args,
    finalAnswer,
  };
}
