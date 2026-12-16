'use client';

import { useEffect } from 'react';
import { motion, useReducedMotion, useSpring, useTransform } from 'motion/react';

interface HealthScoreGaugeProps {
  score: number;
  size?: number;
  showLabel?: boolean;
}

const RADIUS = 42;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function toneForScore(score: number): string {
  if (score >= 80) return 'var(--color-ok)';
  if (score >= 55) return 'var(--color-warn)';
  return 'var(--color-crit)';
}

export function HealthScoreGauge({ score, size = 100, showLabel = true }: HealthScoreGaugeProps) {
  const reduceMotion = useReducedMotion();
  const clamped = Math.min(100, Math.max(0, score));
  const springScore = useSpring(reduceMotion ? clamped : 0, { stiffness: 60, damping: 15 });
  const displayScore = useTransform(springScore, (latest) => Math.round(latest));
  const targetOffset = CIRCUMFERENCE * (1 - clamped / 100);
  const strokeOffset = useSpring(targetOffset, { stiffness: 60, damping: 20 });

  useEffect(() => {
    springScore.set(clamped);
    strokeOffset.set(targetOffset);
  }, [clamped, targetOffset, springScore, strokeOffset]);

  const color = toneForScore(clamped);

  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`Health score ${clamped} of 100`}
      data-testid="health-score-gauge"
    >
      <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
        <circle
          cx="50"
          cy="50"
          r={RADIUS}
          fill="none"
          stroke="var(--color-line)"
          strokeWidth="8"
        />
        <motion.circle
          cx="50"
          cy="50"
          r={RADIUS}
          fill="none"
          stroke={color}
          strokeWidth="8"
          strokeLinecap="round"
          style={{
            strokeDasharray: CIRCUMFERENCE,
            strokeDashoffset: strokeOffset,
          }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <motion.span
          data-testid="health-score-value"
          className="font-mono tabular-nums font-semibold text-white leading-none"
          style={{ fontSize: Math.round(size * 0.28) }}
        >
          {reduceMotion ? clamped : displayScore}
        </motion.span>
        {showLabel && (
          <span className="text-[10px] font-medium text-slate-400 uppercase tracking-wider mt-1">
            Health
          </span>
        )}
      </div>
    </div>
  );
}
