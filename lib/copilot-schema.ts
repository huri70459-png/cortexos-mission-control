import { Type, type Schema } from '@google/genai';

export const copilotSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    summary: {
      type: Type.STRING,
      description: 'Concise 1-2 sentence executive diagnosis of the user PC state.',
    },
    primaryCause: {
      type: Type.STRING,
      description: 'Primary root cause identified from telemetry (e.g., Chrome Memory Pressure).',
    },
    secondaryCause: {
      type: Type.STRING,
      description: 'Secondary contributing factor (e.g., 4 Enabled Startup Apps).',
    },
    confidencePct: {
      type: Type.INTEGER,
      description: 'Diagnostic confidence percentage between 70 and 99.',
    },
    potentialImprovement: {
      type: Type.STRING,
      description: 'Expected measurable gain (e.g., 3.5 GB RAM + 18s boot).',
    },
    findings: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          component: { type: Type.STRING },
          usage: { type: Type.STRING },
          detail: { type: Type.STRING },
        },
        required: ['component', 'usage', 'detail'],
      },
    },
    suggestedActions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          label: { type: Type.STRING },
          description: { type: Type.STRING },
          actionType: {
            type: Type.STRING,
            description:
              'One of: optimize_all, optimize_process, clean_storage, organize_desktop, disable_startup',
          },
          targetId: {
            type: Type.STRING,
            description:
              'Optional process id (chrome, vscode, teams, discord, search) or startup app id (su-steam, su-adobe, su-teams, su-discord).',
          },
          estimatedGain: { type: Type.STRING },
        },
        required: ['id', 'label', 'description', 'actionType', 'estimatedGain'],
      },
    },
  },
  required: [
    'summary',
    'primaryCause',
    'secondaryCause',
    'confidencePct',
    'potentialImprovement',
    'findings',
    'suggestedActions',
  ],
};
