interface SpecPreviewProps {
  jsonPreview: string;
  promptPreview: string;
  onCopyJson: () => void;
  onCopyPrompt: () => void;
}

export function SpecPreview(props: SpecPreviewProps) {
  return (
    <section style={{ display: "grid", gap: 12, background: "#fff", padding: 16, borderRadius: 12 }}>
      <strong>Spec Preview</strong>
      <div>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <span>JSON Spec</span>
          <button onClick={props.onCopyJson}>Copy JSON</button>
        </div>
        <pre style={{ whiteSpace: "pre-wrap", background: "#111827", color: "#f9fafb", padding: 12, borderRadius: 8 }}>
          {props.jsonPreview}
        </pre>
      </div>
      <div>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <span>AI Prompt</span>
          <button onClick={props.onCopyPrompt}>Copy Prompt</button>
        </div>
        <pre style={{ whiteSpace: "pre-wrap", background: "#111827", color: "#f9fafb", padding: 12, borderRadius: 8 }}>
          {props.promptPreview}
        </pre>
      </div>
    </section>
  );
}
