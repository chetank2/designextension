import React from "react";

interface DerivedStringsProps {
  firstName: string;
  lastName: string;
  score: number;
  items: string[];
}

export function DerivedStrings({
  firstName,
  lastName,
  score,
  items,
}: DerivedStringsProps) {
  const fullName = `${firstName} ${lastName}`;
  const greeting = "Welcome, " + fullName + "!";
  const scoreLabel = `Score: ${Math.round(score)}%`;
  const itemCount = `${items.length} item${items.length === 1 ? "" : "s"}`;

  return (
    <div className="flex flex-col gap-2">
      <span style={{ fontSize: 20, fontWeight: 700 }}>{greeting}</span>
      <span style={{ fontSize: 14 }}>{scoreLabel}</span>
      <span style={{ fontSize: 12, color: "#64748b" }}>{itemCount}</span>
    </div>
  );
}
