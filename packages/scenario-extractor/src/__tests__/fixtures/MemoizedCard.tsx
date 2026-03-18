import React, { memo, forwardRef } from "react";

interface MemoizedCardProps {
  title: string;
  description?: string;
  highlighted: boolean;
}

export const MemoizedCard = memo(function MemoizedCard({
  title,
  description,
  highlighted,
}: MemoizedCardProps) {
  const bgColor = highlighted ? "#fef3c7" : "#ffffff";

  return (
    <div style={{ backgroundColor: bgColor, padding: 16, borderRadius: 8 }}>
      <span style={{ fontSize: 18, fontWeight: 700 }}>{title}</span>
      {description && (
        <p style={{ fontSize: 14, color: "#64748b" }}>{description}</p>
      )}
    </div>
  );
});

interface ForwardedInputProps {
  placeholder: string;
  label: string;
}

export const ForwardedInput = forwardRef<HTMLInputElement, ForwardedInputProps>(
  function ForwardedInput({ placeholder, label }: ForwardedInputProps, ref) {
    return (
      <div className="flex flex-col gap-1">
        <span style={{ fontSize: 12, fontWeight: 600 }}>{label}</span>
        <input ref={ref} placeholder={placeholder} />
      </div>
    );
  },
);
