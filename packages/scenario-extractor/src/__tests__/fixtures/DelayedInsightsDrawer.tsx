interface InsightItem {
  id: string;
  label: string;
  value: number;
}

interface DelayedInsightsDrawerProps {
  isOpen: boolean;
  title: string;
  insights: InsightItem[];
  selectedTab: "overview" | "details" | "history";
  onClose?: () => void;
}

export function DelayedInsightsDrawer({ isOpen, title, insights, selectedTab }: DelayedInsightsDrawerProps) {
  if (!isOpen) {
    return null;
  }

  return (
    <aside style={{ width: 400, borderLeft: "1px solid #e2e8f0", backgroundColor: "#ffffff", padding: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <h2 style={{ fontSize: 20, fontWeight: 700 }}>{title}</h2>
      </div>
      <nav style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <span style={{ fontWeight: selectedTab === "overview" ? 700 : 400 }}>Overview</span>
        <span style={{ fontWeight: selectedTab === "details" ? 700 : 400 }}>Details</span>
        <span style={{ fontWeight: selectedTab === "history" ? 700 : 400 }}>History</span>
      </nav>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {insights.map((item) => (
          <div key={item.id} style={{ display: "flex", justifyContent: "space-between", padding: 12, borderRadius: 8, backgroundColor: "#f8fafc" }}>
            <span style={{ fontSize: 14 }}>{item.label}</span>
            <span style={{ fontSize: 14, fontWeight: 600 }}>{item.value}</span>
          </div>
        ))}
      </div>
    </aside>
  );
}
