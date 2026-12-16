'use client';

import { useMemo, useState } from 'react';
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Cpu, Globe, PauseCircle, ShieldAlert, Trash2, Zap } from 'lucide-react';
import type {
  NetworkEndpoint,
  ProcessChild,
  ProcessEntry,
  ProcessRiskTier,
} from '@/lib/cortex-types';
import { evaluateProcessRisk } from '@/lib/cortex-engine';

interface ProcessNodeData extends Record<string, unknown> {
  title: string;
  subtitle: string;
  ramText: string;
  cpuText: string;
  risk: ProcessRiskTier;
  statusLabel: string;
  isParent: boolean;
  childId?: string;
}

const RISK_STYLES: Record<
  ProcessRiskTier,
  { border: string; bg: string; badge: string }
> = {
  Safe: {
    border: 'border-ok/50',
    bg: 'bg-bg/95',
    badge: 'text-ok',
  },
  Moderate: {
    border: 'border-warn/60',
    bg: 'bg-bg/95',
    badge: 'text-warn',
  },
  Critical: {
    border: 'border-crit/75',
    bg: 'bg-crit/10',
    badge: 'text-crit',
  },
};

function CortexProcessNode({ data, selected }: NodeProps<Node<ProcessNodeData>>) {
  const style = RISK_STYLES[data.risk];
  return (
    <div
      className={`min-w-[200px] max-w-[225px] rounded-xl border px-3.5 py-2.5 shadow-lg transition-shadow ${
        style.border
      } ${style.bg} ${selected ? 'ring-2 ring-accent' : ''}`}
    >
      {!data.isParent && (
        <Handle
          type="target"
          position={Position.Left}
          className="!w-2 !h-2 !bg-accent-strong !border-0"
        />
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-white truncate">
          {data.title}
        </span>
        <span className={`text-xs font-mono font-medium shrink-0 ${style.badge}`}>
          {data.risk}
        </span>
      </div>
      <div className="text-xs text-slate-400 truncate mt-0.5">
        {data.subtitle}
      </div>
      <div className="mt-2 pt-1.5 border-t border-white/[0.08] flex items-center justify-between text-xs font-mono tabular-nums text-slate-200">
        <span>RAM: {data.ramText}</span>
        <span>CPU: {data.cpuText}</span>
      </div>
      {data.statusLabel !== 'running' && (
        <div className="mt-1 text-xs font-mono text-ok">
          Status: {data.statusLabel}
        </div>
      )}
      {data.isParent && (
        <Handle
          type="source"
          position={Position.Right}
          className="!w-2 !h-2 !bg-accent-strong !border-0"
        />
      )}
    </div>
  );
}

interface NetworkNodeData extends Record<string, unknown> {
  endpoint: NetworkEndpoint;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(1)} KB`;
  return `${bytes} B`;
}

function CortexNetworkNode({ data, selected }: NodeProps<Node<NetworkNodeData>>) {
  const { endpoint } = data;
  const totalBytes = endpoint.bytesSent + endpoint.bytesReceived;
  const isHeavy = totalBytes > 10_000_000;
  return (
    <div
      className={`min-w-[190px] max-w-[215px] rounded-xl border px-3.5 py-2.5 shadow-lg ${
        isHeavy ? 'border-warn/60 bg-bg/95' : 'border-ok/50 bg-bg/95'
      } ${selected ? 'ring-2 ring-accent' : ''}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!w-2 !h-2 !bg-accent-strong !border-0"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-white truncate font-mono">
          {endpoint.domain ?? endpoint.ip}
        </span>
        <span
          className={`text-[10px] font-mono font-medium shrink-0 px-1.5 py-0.5 rounded ${
            isHeavy ? 'text-warn bg-warn/10' : 'text-ok bg-ok/10'
          }`}
        >
          {endpoint.protocol}
        </span>
      </div>
      <div className="text-xs text-slate-400 truncate mt-0.5 font-mono">
        {endpoint.domain ? endpoint.ip : ''}:{endpoint.port}
      </div>
      <div className="mt-2 pt-1.5 border-t border-white/[0.08] flex items-center justify-between text-xs font-mono tabular-nums text-slate-200">
        <span className="text-ok">↑ {formatBytes(endpoint.bytesSent)}</span>
        <span className="text-accent">↓ {formatBytes(endpoint.bytesReceived)}</span>
      </div>
    </div>
  );
}

const nodeTypes = {
  cortexNode: CortexProcessNode,
  networkNode: CortexNetworkNode,
};

interface ProcessDependencyGraphProps {
  process: ProcessEntry;
  onChildAction: (
    processId: string,
    childId: string,
    action: 'suspend' | 'kill' | 'optimize',
  ) => void;
}

export function ProcessDependencyGraph({
  process,
  onChildAction,
}: ProcessDependencyGraphProps) {
  const [selectedChildId, setSelectedChildId] = useState<string | null>(
    process.children[0]?.id ?? null,
  );
  const [selectedEndpointId, setSelectedEndpointId] = useState<string | null>(null);

  const parentEval = evaluateProcessRisk(process);

  const { nodes, edges } = useMemo(() => {
    const childCount = process.children.length;
    const totalHeight = Math.max(1, childCount - 1) * 90;
    const parentY = totalHeight / 2;

    const rootNode: Node<ProcessNodeData> = {
      id: `parent-${process.id}`,
      type: 'cortexNode',
      position: { x: 20, y: parentY },
      data: {
        title: process.executable,
        subtitle: `Risk Score ${parentEval.score}/100 · ${process.childrenCount} threads`,
        ramText: `${process.ramGb} GB`,
        cpuText: `${process.cpuPct}%`,
        risk: parentEval.tier,
        statusLabel: 'running',
        isParent: true,
      },
    };

    const childNodes: Node<ProcessNodeData>[] = process.children.map((child, idx) => ({
      id: child.id,
      type: 'cortexNode',
      position: { x: 320, y: idx * 90 },
      data: {
        title: child.name,
        subtitle: child.role,
        ramText: `${child.ramMb} MB`,
        cpuText: `${child.cpuPct}%`,
        risk: child.risk,
        statusLabel: child.status,
        isParent: false,
        childId: child.id,
      },
    }));

    const graphEdges: Edge[] = process.children.map((child) => ({
      id: `edge-${process.id}-${child.id}`,
      source: `parent-${process.id}`,
      target: child.id,
      animated: child.status === 'running' && child.risk === 'Critical',
      style: {
        stroke:
          child.status !== 'running'
            ? 'var(--color-line)'
            : child.risk === 'Critical'
              ? 'var(--color-crit)'
              : child.risk === 'Moderate'
                ? 'var(--color-warn)'
                : 'var(--color-ok)',
        strokeWidth: 1.75,
      },
    }));

    const endpoints = process.networkEndpoints ?? [];
    const endpointNodes: Node<NetworkNodeData>[] = endpoints.map((endpoint, idx) => ({
      id: endpoint.id,
      type: 'networkNode',
      position: { x: 620, y: idx * 90 },
      data: { endpoint },
    }));
    const endpointEdges: Edge[] = endpoints.map((endpoint) => {
      const total = endpoint.bytesSent + endpoint.bytesReceived;
      return {
        id: `net-edge-${process.id}-${endpoint.id}`,
        source: childNodes[0]?.id ?? `parent-${process.id}`,
        target: endpoint.id,
        animated: total > 10_000_000,
        style: {
          stroke: total > 10_000_000 ? 'var(--color-warn)' : 'var(--color-ok)',
          strokeWidth: 1.75,
          strokeDasharray: '5 3',
        },
      };
    });

    return {
      nodes: [rootNode, ...childNodes, ...endpointNodes],
      edges: [...graphEdges, ...endpointEdges],
    };
  }, [process, parentEval.score, parentEval.tier]);

  const activeChild: ProcessChild | undefined =
    process.children.find((c) => c.id === selectedChildId) ?? process.children[0];
  const selectedEndpoint: NetworkEndpoint | undefined =
    process.networkEndpoints?.find((e) => e.id === selectedEndpointId);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Cpu className="w-4 h-4 text-accent" aria-hidden="true" />
          <h3 className="text-base font-display font-semibold text-white">
            Process Dependency Graph · {process.executable}
          </h3>
        </div>
        <div className="flex items-center gap-4 text-xs font-mono text-slate-400">
          <span className="text-ok">Safe</span>
          <span className="text-warn">Heavy</span>
          <span className="text-crit">Critical</span>
        </div>
      </div>

      <div
        data-testid="process-dependency-flow"
        className="h-[380px] w-full rounded-xl border border-white/[0.08] bg-bg/80 overflow-hidden"
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.14 }}
          onNodeClick={(_, node) => {
            if ('endpoint' in node.data) {
              setSelectedEndpointId(node.id);
              return;
            }
            if (node.data && typeof node.data.childId === 'string') {
              setSelectedChildId(node.data.childId);
              setSelectedEndpointId(null);
            }
          }}
        >
          <Background color="color-mix(in srgb, var(--color-muted) 12%, transparent)" gap={20} />
          <Controls showInteractive={false} className="!bg-surface !border-white/10 !fill-white" />
        </ReactFlow>
      </div>

      {selectedEndpoint && (
        <div className="rounded-xl border border-white/[0.08] bg-bg/60 p-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
              <span className="text-sm font-semibold text-white truncate font-mono">
                {selectedEndpoint.domain ?? selectedEndpoint.ip}
              </span>
              <span className="font-mono text-xs text-slate-400">
                :{selectedEndpoint.port} · {selectedEndpoint.protocol}
              </span>
            </div>
            <p className="text-xs font-mono tabular-nums text-slate-400 mt-1">
              Sent {formatBytes(selectedEndpoint.bytesSent)} · Received{' '}
              {formatBytes(selectedEndpoint.bytesReceived)} · {process.executable}
            </p>
          </div>
        </div>
      )}

      {activeChild && (
        <div className="rounded-xl border border-white/[0.08] bg-bg/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
              <span className="text-sm font-semibold text-white truncate">
                {activeChild.name}
              </span>
              <span className="font-mono text-xs text-slate-400">
                · {activeChild.status}
              </span>
            </div>
            <p className="text-xs font-mono tabular-nums text-slate-400 mt-1">
              {activeChild.role} · RAM: {activeChild.ramMb} MB · CPU: {activeChild.cpuPct}% ·
              Impact: {activeChild.risk}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={activeChild.status !== 'running'}
              onClick={() => onChildAction(process.id, activeChild.id, 'suspend')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
            >
              <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
              Suspend
            </button>
            <button
              type="button"
              disabled={activeChild.status !== 'running'}
              onClick={() => onChildAction(process.id, activeChild.id, 'optimize')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-accent-strong hover:bg-accent-hover disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              Optimize
            </button>
            <button
              type="button"
              disabled={activeChild.status === 'terminated'}
              onClick={() => onChildAction(process.id, activeChild.id, 'kill')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-crit bg-crit/10 hover:bg-crit/20 border border-crit/30 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Kill
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
