interface DashboardHeaderProps {
  title: string;
  subtitle?: string;
  alertCount: number;
  dimension: "transporter" | "route" | "vehicle";
  showFilters: boolean;
}

export function DashboardHeader({ title, subtitle, alertCount, dimension, showFilters }: DashboardHeaderProps) {
  return (
    <header className="flex flex-row items-center justify-between px-6 py-4 bg-surface-primary">
      <div className="flex flex-col gap-1">
        <h1 style={{ fontSize: 24, fontWeight: 700 }}>{title}</h1>
        {subtitle && <p style={{ fontSize: 14, color: "#64748b" }}>{subtitle}</p>}
      </div>
      <div className="flex flex-row gap-3 items-center">
        {alertCount > 0 && <span style={{ color: "#ef4444", fontWeight: 600 }}>{alertCount} alerts</span>}
        {showFilters && (
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <span>Dimension: {dimension}</span>
          </div>
        )}
      </div>
    </header>
  );
}
