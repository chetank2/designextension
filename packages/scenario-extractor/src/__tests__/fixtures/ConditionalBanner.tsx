import React from "react";

interface ConditionalBannerProps {
  isVisible: boolean;
  variant: "info" | "warning" | "error";
  message: string;
  showDismiss?: boolean;
}

export function ConditionalBanner({
  isVisible,
  variant,
  message,
  showDismiss,
}: ConditionalBannerProps) {
  const bgColor =
    variant === "error"
      ? "#fef2f2"
      : variant === "warning"
        ? "#fffbeb"
        : "#eff6ff";

  const iconLabel =
    variant === "error"
      ? "error-circle"
      : variant === "warning"
        ? "warning-triangle"
        : "info-circle";

  return (
    <div>
      {isVisible ? (
        <div
          style={{ backgroundColor: bgColor, padding: 12, borderRadius: 8 }}
          className="flex items-center gap-3"
        >
          <span>{iconLabel}</span>
          <span style={{ flex: 1 }}>{message}</span>
          {showDismiss && <button>Dismiss</button>}
        </div>
      ) : null}
    </div>
  );
}
