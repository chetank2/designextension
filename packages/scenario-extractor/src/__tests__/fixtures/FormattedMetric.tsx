import React from "react";

interface FormattedMetricProps {
  label: string;
  value: number;
  unit: string;
  precision?: number;
}

export function FormattedMetric({
  label,
  value,
  unit,
  precision = 1,
}: FormattedMetricProps) {
  const displayValue = value.toFixed(precision);
  const displayLabel = label.toUpperCase();
  const summary = `${displayLabel}: ${displayValue}${unit}`;

  return (
    <div className="flex flex-col gap-1">
      <span style={{ fontSize: 12, color: "#64748b" }}>{displayLabel}</span>
      <span style={{ fontSize: 24, fontWeight: 700 }}>{displayValue}</span>
      <span style={{ fontSize: 12, color: "#94a3b8" }}>{summary}</span>
    </div>
  );
}
