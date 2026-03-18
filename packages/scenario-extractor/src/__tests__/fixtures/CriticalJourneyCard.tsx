interface CriticalJourneyCardProps {
  journeyId: string;
  vehicleNumber: string;
  status: "delayed" | "critical" | "on-time";
  delayMinutes: number;
  alerts: string[];
  transporter: string;
  onClick?: () => void;
}

export function CriticalJourneyCard({ journeyId, vehicleNumber, status, delayMinutes, alerts, transporter }: CriticalJourneyCardProps) {
  const isUrgent = status === "critical" || delayMinutes > 120;
  const statusColor = status === "on-time" ? "#22c55e" : status === "delayed" ? "#f59e0b" : "#ef4444";

  return (
    <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: 16, backgroundColor: isUrgent ? "#fef2f2" : "#ffffff" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <span style={{ fontWeight: 600, fontSize: 16 }}>{journeyId}</span>
          <span style={{ marginLeft: 8, color: "#64748b", fontSize: 14 }}>{vehicleNumber}</span>
        </div>
        <span style={{ color: statusColor, fontWeight: 600, fontSize: 14 }}>{status}</span>
      </div>
      <div style={{ marginTop: 8, fontSize: 14, color: "#475569" }}>
        <span>Transporter: {transporter}</span>
        {delayMinutes > 0 && <span style={{ marginLeft: 12, color: "#ef4444" }}>Delayed {delayMinutes}min</span>}
      </div>
      {alerts.length > 0 && (
        <div style={{ marginTop: 8, display: "flex", gap: 4 }}>
          {alerts.map((alert) => (
            <span key={alert} style={{ padding: "2px 8px", borderRadius: 4, backgroundColor: "#fee2e2", fontSize: 12 }}>{alert}</span>
          ))}
        </div>
      )}
    </div>
  );
}
